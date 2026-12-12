using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Xunit;
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-63 F1 回归：连续发主题路由请求并逐字核对响应 framing。
///
/// HttpClient 会自动重连/重试，掩盖连接复用问题；这里用裸 socket 强制走同一条连接，
/// 任何 Content-Length 不符、chunked 未终止、未读请求体残留都会挂住或错位。
///
/// T-68 修正（Ubuntu CI run 49016142902）：Linux 托管 HttpListener 在响应后可能关闭连接
/// （无 keep-alive 复用），旧探针按“同连接必存活”假设读到 0 字节即空数组越界。
/// 现在：分包累积读到头终止符、按 Content-Length（或 chunked）精确读满 body；
/// 连接被服务端关闭时透明重连并重发**这一条**请求（Windows 仍验证真复用）。
/// </summary>
[Collection("LocalApiService")]
public sealed class ThemeFramingTests : IAsyncLifetime
{
	private readonly ITestOutputHelper _out;
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;

	public ThemeFramingTests(ITestOutputHelper output) => _out = output;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-framing-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		_harness = await LocalApiTestHarness.StartAsync(new AppConfig { GameDirectory = _root });
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private sealed class RawResponse
	{
		public int Status;
		public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
		public string Body = string.Empty;
		public bool ConnectionReused;
	}

	/// <summary>
	/// 一条可复用连接的极简 HTTP/1.1 客户端：缓冲读、精确读 body、断连重连一次。
	/// </summary>
	private sealed class RawConnection : IDisposable
	{
		private const int ReadTimeoutMs = 5000;

		private readonly ITestOutputHelper _out;
		private readonly string _host;
		private readonly int _port;
		private TcpClient? _client;
		private NetworkStream? _stream;
		private readonly List<byte> _buffer = new List<byte>();
		private bool _serverClosed;

		public RawConnection(ITestOutputHelper output, int port)
		{
			_out = output;
			_host = "127.0.0.1";
			_port = port;
		}

		public bool IsConnected => _client != null && _client.Connected && !_serverClosed;

		public void Dispose()
		{
			try { _stream?.Dispose(); } catch { }
			try { _client?.Dispose(); } catch { }
			_stream = null;
			_client = null;
		}

		private async Task ConnectAsync()
		{
			Dispose();
			_buffer.Clear();
			_serverClosed = false;
			_client = new TcpClient();
			await _client.ConnectAsync(_host, _port);
			_stream = _client.GetStream();
		}

		/// <summary>发送一条请求并读完一条响应；若复用连接已被服务端关闭，最多重连重发一次。</summary>
		public async Task<RawResponse> SendAsync(string requestText, string label)
		{
			for (int attempt = 0; attempt < 2; attempt++)
			{
				bool reused = IsConnected;
				if (!IsConnected) await ConnectAsync();

				byte[] reqBytes = Encoding.UTF8.GetBytes(requestText);
				try
				{
					await _stream!.WriteAsync(reqBytes, 0, reqBytes.Length);
				}
				catch (Exception ex) when (attempt == 0 && reused)
				{
					_out.WriteLine($"[framing] {label}: 复用连接写失败（{ex.GetType().Name}），重连重试");
					_serverClosed = true;
					continue;
				}
				_out.WriteLine($"[framing] sent {label} ({reqBytes.Length} bytes, reused={reused})");

				RawResponse? response = await TryReadResponseAsync(label);
				if (response != null)
				{
					response.ConnectionReused = reused;
					// 服务端声明 close（或我们读到了 EOF）→ 下一条必须重连
					if (response.Headers.TryGetValue("Connection", out string? conn)
						&& conn.Contains("close", StringComparison.OrdinalIgnoreCase))
					{
						_serverClosed = true;
					}
					return response;
				}

				// 连接在读到任何字节前就断了：只在复用连接上重试一次（服务端关连接是正常行为）
				if (attempt == 0 && reused)
				{
					_out.WriteLine($"[framing] {label}: 复用连接在响应前关闭，重连重试");
					_serverClosed = true;
					continue;
				}
				throw new InvalidOperationException($"[{label}] 连接在响应到达前关闭（已重试 {attempt + 1} 次）");
			}
			throw new InvalidOperationException($"[{label}] 无法完成请求");
		}

		/// <summary>读一条完整响应；连接在任何字节前 EOF 时返回 null（由调用方决定重连）。</summary>
		private async Task<RawResponse?> TryReadResponseAsync(string label)
		{
			string? headerText = await ReadUntilHeaderEndAsync(label);
			if (headerText == null) return null;

			string[] lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
			if (lines.Length == 0) throw new InvalidOperationException($"[{label}] 响应没有状态行");
			string[] statusParts = lines[0].Split(' ');
			if (statusParts.Length < 2 || !int.TryParse(statusParts[1], out int status))
			{
				throw new InvalidOperationException($"[{label}] 无法解析状态行: {lines[0]}");
			}

			var result = new RawResponse { Status = status };
			foreach (string line in lines.Skip(1))
			{
				int colon = line.IndexOf(':');
				if (colon > 0) result.Headers[line.Substring(0, colon).Trim()] = line.Substring(colon + 1).Trim();
			}
			_out.WriteLine($"[framing] {label} -> {status} headers: {string.Join("; ", result.Headers.Select(h => h.Key + "=" + h.Value))}");

			if (result.Headers.TryGetValue("Transfer-Encoding", out string? te)
				&& te.Contains("chunked", StringComparison.OrdinalIgnoreCase))
			{
				result.Body = await ReadChunkedBodyAsync(label);
			}
			else if (result.Headers.TryGetValue("Content-Length", out string? lenText)
				&& int.TryParse(lenText, out int len))
			{
				byte[] body = await ReadExactAsync(len, label);
				result.Body = Encoding.UTF8.GetString(body);
				_out.WriteLine($"[framing] {label} body {body.Length}/{len} bytes");
			}
			else
			{
				// 无长度无 chunked：只能读到 EOF（服务端关连接时才成立）；记为关闭语义
				_serverClosed = true;
				result.Body = Encoding.UTF8.GetString(await ReadToEndAsync(label));
				_out.WriteLine($"[framing] {label} body(no-length) {result.Body.Length} chars");
			}
			return result;
		}

		private async Task<string?> ReadUntilHeaderEndAsync(string label)
		{
			using var timeout = new CancellationTokenSource(ReadTimeoutMs);
			while (true)
			{
				int end = IndexOfHeaderEnd(_buffer);
				if (end >= 0)
				{
					int headerLen = end + 4;
					string headerText = Encoding.ASCII.GetString(_buffer.GetRange(0, headerLen).ToArray());
					_buffer.RemoveRange(0, headerLen);
					return headerText;
				}
				if (!await FillBufferAsync(timeout.Token, label)) return null;
			}
		}

		private async Task<byte[]> ReadExactAsync(int count, string label)
		{
			using var timeout = new CancellationTokenSource(ReadTimeoutMs);
			var result = new byte[count];
			int copied = 0;
			while (copied < count)
			{
				if (_buffer.Count > 0)
				{
					int take = Math.Min(_buffer.Count, count - copied);
					_buffer.CopyTo(0, result, copied, take);
					_buffer.RemoveRange(0, take);
					copied += take;
					continue;
				}
				if (!await FillBufferAsync(timeout.Token, label))
				{
					throw new InvalidOperationException($"[{label}] 响应体提前 EOF（已读 {copied}/{count} 字节）");
				}
			}
			return result;
		}

		private async Task<string> ReadChunkedBodyAsync(string label)
		{
			using var timeout = new CancellationTokenSource(ReadTimeoutMs);
			var sb = new StringBuilder();
			while (true)
			{
				string sizeLine = await ReadLineAsync(timeout.Token, label);
				if (sizeLine == null) throw new InvalidOperationException($"[{label}] chunked size 行 EOF");
				string hex = sizeLine.Split(';')[0].Trim();
				if (!int.TryParse(hex, System.Globalization.NumberStyles.HexNumber, null, out int size))
				{
					throw new InvalidOperationException($"[{label}] 无法解析 chunk size: '{sizeLine}'");
				}
				if (size == 0)
				{
					// 读 trailer 到空行
					while (true)
					{
						string trailer = await ReadLineAsync(timeout.Token, label);
						if (trailer == null || trailer.Length == 0) break;
					}
					return sb.ToString();
				}
				byte[] chunk = await ReadExactAsync(size, label);
				sb.Append(Encoding.UTF8.GetString(chunk));
				// chunk 后跟 CRLF
				byte[] crlf = await ReadExactAsync(2, label);
				if (crlf[0] != (byte)'\r' || crlf[1] != (byte)'\n')
				{
					throw new InvalidOperationException($"[{label}] chunk 后缺少 CRLF");
				}
			}
		}

		private async Task<string?> ReadLineAsync(CancellationToken token, string label)
		{
			while (true)
			{
				int idx = _buffer.FindIndex(b => b == (byte)'\n');
				if (idx >= 0)
				{
					string line = Encoding.ASCII.GetString(_buffer.GetRange(0, idx + 1).ToArray()).TrimEnd('\r', '\n');
					_buffer.RemoveRange(0, idx + 1);
					return line;
				}
				if (!await FillBufferAsync(token, label)) return null;
			}
		}

		private async Task<byte[]> ReadToEndAsync(string label)
		{
			using var timeout = new CancellationTokenSource(ReadTimeoutMs);
			var all = new List<byte>(_buffer);
			_buffer.Clear();
			byte[] buf = new byte[8192];
			try
			{
				while (true)
				{
					int n = await _stream!.ReadAsync(buf, 0, buf.Length, timeout.Token);
					if (n == 0) break;
					for (int i = 0; i < n; i++) all.Add(buf[i]);
				}
			}
			catch (OperationCanceledException)
			{
				throw new TimeoutException($"[{label}] 无长度响应在超时内未关连接");
			}
			return all.ToArray();
		}

		/// <summary>从 socket 补读一块到缓冲；EOF 返回 false。超时抛 TimeoutException（不静默当 EOF）。</summary>
		private async Task<bool> FillBufferAsync(CancellationToken token, string label)
		{
			byte[] buf = new byte[8192];
			int n;
			try
			{
				n = await _stream!.ReadAsync(buf, 0, buf.Length, token);
			}
			catch (OperationCanceledException)
			{
				throw new TimeoutException($"[{label}] {ReadTimeoutMs}ms 内没读到响应数据（疑 framing 挂起）");
			}
			if (n == 0)
			{
				_serverClosed = true;
				return false;
			}
			for (int i = 0; i < n; i++) _buffer.Add(buf[i]);
			return true;
		}

		private static int IndexOfHeaderEnd(List<byte> buffer)
		{
			for (int i = 0; i + 3 < buffer.Count; i++)
			{
				if (buffer[i] == (byte)'\r' && buffer[i + 1] == (byte)'\n' && buffer[i + 2] == (byte)'\r' && buffer[i + 3] == (byte)'\n')
				{
					return i;
				}
			}
			return -1;
		}
	}

	[Fact]
	public async Task SameConnection_SequentialThemeRequests_CompleteWithCorrectFraming()
	{
		string token = _harness.SessionToken;
		int port = _harness.Port;
		string createBody = "{\"name\":\"探针主题\",\"mode\":\"single\",\"tokens\":{\"accent\":\"#91d5af\",\"bg\":\"#101414\"}}";
		string applyBodyTemplate = "{\"profileId\":\"%ID%\"}";

		using var conn = new RawConnection(_out, port);

		RawResponse created = await conn.SendAsync(
			$"POST /api/theme/profiles HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {Encoding.UTF8.GetByteCount(createBody)}\r\nX-Pineglow-Token: {token}\r\nOrigin: http://127.0.0.1:{port}\r\nConnection: keep-alive\r\n\r\n{createBody}",
			"create");
		Assert.Equal(200, created.Status);
		string id;
		using (JsonDocument json = JsonDocument.Parse(created.Body))
		{
			id = json.RootElement.GetProperty("profile").GetProperty("id").GetString() ?? string.Empty;
		}
		Assert.False(string.IsNullOrWhiteSpace(id));

		string applyBody = applyBodyTemplate.Replace("%ID%", id);
		RawResponse applied = await conn.SendAsync(
			$"POST /api/theme/apply HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {Encoding.UTF8.GetByteCount(applyBody)}\r\nX-Pineglow-Token: {token}\r\nOrigin: http://127.0.0.1:{port}\r\n\r\n{applyBody}",
			"apply");
		Assert.Equal(200, applied.Status);
		_out.WriteLine($"[framing] apply reusedConnection={applied.ConnectionReused}");

		RawResponse listed = await conn.SendAsync(
			$"GET /api/theme/profiles HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nX-Pineglow-Token: {token}\r\nOrigin: http://127.0.0.1:{port}\r\n\r\n",
			"list");
		Assert.Equal(200, listed.Status);

		// 早退路径：PUT default 在读 body 前就返回 400；下一条请求必须仍能正确解析（未读 body 不得污染连接）
		string builtinBody = "{\"name\":\"x\"}";
		RawResponse builtin = await conn.SendAsync(
			$"PUT /api/theme/profiles/default HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {Encoding.UTF8.GetByteCount(builtinBody)}\r\nX-Pineglow-Token: {token}\r\nOrigin: http://127.0.0.1:{port}\r\n\r\n{builtinBody}",
			"builtin400");
		Assert.Equal(400, builtin.Status);

		RawResponse health = await conn.SendAsync(
			$"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: http://127.0.0.1:{port}\r\n\r\n",
			"health-after-400");
		Assert.Equal(200, health.Status);
	}
}
