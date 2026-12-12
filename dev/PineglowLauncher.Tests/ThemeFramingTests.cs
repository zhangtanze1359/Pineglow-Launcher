using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Xunit;
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-63 F1 回归：同一条 TCP 连接上连续发主题路由请求，逐字核对响应 framing。
/// HttpClient 会自动重连/重试，掩盖连接复用问题；这里用裸 socket 强制复用，
/// 任何 Content-Length 不符、chunked 未终止、未读请求体残留都会在这里挂住或错位。
/// 结论锚点（2026-12-13）：create/apply/list 长度逐字一致；
/// PUT default 的早退 400（未读请求体）后同一连接下一条请求 GET /api/health 仍完整。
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
	}

	private async Task<RawResponse> SendRawAsync(NetworkStream stream, string requestText, string label)
	{
		byte[] reqBytes = Encoding.UTF8.GetBytes(requestText);
		await stream.WriteAsync(reqBytes, 0, reqBytes.Length);
		_out.WriteLine($"[probe] sent {label} ({reqBytes.Length} bytes)");

		// 读响应头（到 \r\n\r\n），带超时
		using var timeout = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(5));
		var headerBytes = new List<byte>();
		byte[] one = new byte[1];
		try
		{
			while (true)
			{
				int n = await stream.ReadAsync(one, 0, 1, timeout.Token);
				if (n == 0) break;
				headerBytes.Add(one[0]);
				if (headerBytes.Count >= 4
					&& headerBytes[headerBytes.Count - 4] == (byte)'\r'
					&& headerBytes[headerBytes.Count - 3] == (byte)'\n'
					&& headerBytes[headerBytes.Count - 2] == (byte)'\r'
					&& headerBytes[headerBytes.Count - 1] == (byte)'\n')
				{
					break;
				}
			}
		}
		catch (OperationCanceledException)
		{
			throw new TimeoutException($"[{label}] 5 秒内没读到完整响应头（疑 framing 挂起）");
		}

		string headerText = Encoding.ASCII.GetString(headerBytes.ToArray());
		_out.WriteLine($"[probe] {label} headers:\n{headerText.TrimEnd()}");
		string[] lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
		var result = new RawResponse();
		int.TryParse(lines[0].Split(' ')[1], out result.Status);
		foreach (string line in lines.Skip(1))
		{
			int colon = line.IndexOf(':');
			if (colon > 0) result.Headers[line.Substring(0, colon).Trim()] = line.Substring(colon + 1).Trim();
		}

		if (result.Headers.TryGetValue("Content-Length", out string? lenText) && int.TryParse(lenText, out int len))
		{
			byte[] body = new byte[len];
			int read = 0;
			while (read < len)
			{
				int n = await stream.ReadAsync(body, read, len - read, timeout.Token);
				if (n == 0) break;
				read += n;
			}
			result.Body = Encoding.UTF8.GetString(body, 0, read);
			_out.WriteLine($"[probe] {label} body {read}/{len} bytes: {result.Body}");
			Assert.Equal(len, read);
		}
		else
		{
			_out.WriteLine($"[probe] {label} NO Content-Length (headers: {string.Join(",", result.Headers.Keys)})");
		}
		return result;
	}

	[Fact]
	public async Task SameConnection_SequentialThemeRequests_CompleteWithCorrectFraming()
	{
		string token = _harness.SessionToken;
		int port = _harness.Port;
		string createBody = "{\"name\":\"探针主题\",\"mode\":\"single\",\"tokens\":{\"accent\":\"#91d5af\",\"bg\":\"#101414\"}}";
		string applyBodyTemplate = "{\"profileId\":\"%ID%\"}";

		using var client = new TcpClient();
		await client.ConnectAsync("127.0.0.1", port);
		NetworkStream stream = client.GetStream();

		RawResponse created = await SendRawAsync(stream,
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
		RawResponse applied = await SendRawAsync(stream,
			$"POST /api/theme/apply HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {Encoding.UTF8.GetByteCount(applyBody)}\r\nX-Pineglow-Token: {token}\r\nOrigin: http://127.0.0.1:{port}\r\n\r\n{applyBody}",
			"apply");
		Assert.Equal(200, applied.Status);

		RawResponse listed = await SendRawAsync(stream,
			$"GET /api/theme/profiles HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nX-Pineglow-Token: {token}\r\nOrigin: http://127.0.0.1:{port}\r\n\r\n",
			"list");
		Assert.Equal(200, listed.Status);

		// 早退路径：PUT default 在读 body 前就返回 400；下一条请求必须仍能正确解析（未读 body 不得污染连接）
		string builtinBody = "{\"name\":\"x\"}";
		RawResponse builtin = await SendRawAsync(stream,
			$"PUT /api/theme/profiles/default HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {Encoding.UTF8.GetByteCount(builtinBody)}\r\nX-Pineglow-Token: {token}\r\nOrigin: http://127.0.0.1:{port}\r\n\r\n{builtinBody}",
			"builtin400");
		Assert.Equal(400, builtin.Status);

		RawResponse health = await SendRawAsync(stream,
			$"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: http://127.0.0.1:{port}\r\n\r\n",
			"health-after-400");
		Assert.Equal(200, health.Status);
	}
}
