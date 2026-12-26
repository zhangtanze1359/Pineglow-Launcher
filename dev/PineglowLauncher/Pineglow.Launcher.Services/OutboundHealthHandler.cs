using System;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 把每一次真实出站请求的成败记到 <see cref="OutboundHealth"/>。
/// 只观测、不改变任何请求语义（不重试、不改超时、不吞异常）——异常原样抛回调用方。
/// </summary>
public sealed class OutboundHealthHandler : DelegatingHandler
{
	public OutboundHealthHandler(HttpMessageHandler inner) : base(inner) { }

	protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
	{
		DateTimeOffset now = DateTimeOffset.UtcNow;
		try
		{
			HttpResponseMessage response = await base.SendAsync(request, cancellationToken).ConfigureAwait(false);
			// 5xx 视作「外呼通路有问题但服务器在」，仍记成功：判离线只看「连不上」这一类。
			OutboundHealth.RecordSuccess(now);
			return response;
		}
		catch (Exception ex) when (ex is HttpRequestException || ex is TaskCanceledException || ex is OperationCanceledException)
		{
			OutboundHealth.RecordFailure(now, ex.GetType().Name);
			throw;
		}
	}
}
