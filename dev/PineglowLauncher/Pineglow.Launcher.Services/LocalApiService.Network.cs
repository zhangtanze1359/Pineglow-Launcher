using System.Net;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	/// <summary>
	/// W3-3 补口：被动外呼连通性。只返回「已经发生过的出站请求」的统计，
	/// 不发起任何探测（与 W3-1「不为探测发额外请求」保持一致）。
	/// 放在独立端点而不是塞进 /api/state：状态响应所在文件已到 600 行守卫线。
	/// </summary>
	private static async Task HandleGetNetworkAsync(HttpListenerResponse response)
	{
		OutboundHealthSnapshot snap = OutboundHealth.Snapshot();
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			source = "passive",
			note = "被动统计最近一次外呼结果，不主动探测；online=null 表示尚无数据（不要据此显示离线）。",
			online = snap.Online,
			lastSuccessAt = snap.LastSuccessAt,
			lastFailureAt = snap.LastFailureAt,
			lastFailureKind = snap.LastFailureKind
		});
	}
}
