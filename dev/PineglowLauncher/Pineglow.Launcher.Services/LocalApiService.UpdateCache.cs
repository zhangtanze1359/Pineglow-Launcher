using System.Net;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

public partial class LocalApiService
{
	/// <summary>W3-3 R7：清除本机离线更新清单缓存（只删 update-cache/manifest.json，不删下载包/配置/存档）。</summary>
	private static async Task HandleClearUpdateCacheAsync(HttpListenerResponse response)
	{
		UpdateManifestCache.Clear();
		await WriteJsonAsync(response, 200, new { ok = true, message = "已清除本机离线更新清单缓存。" });
	}
}
