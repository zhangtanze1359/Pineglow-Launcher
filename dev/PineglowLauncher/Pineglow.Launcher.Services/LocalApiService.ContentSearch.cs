using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 发现资源的远程搜索（模组 / 整合包 / 资源包 / 光影）：分页、排序、来源与加载器参数都在这里解析。
/// </summary>
public static partial class LocalApiService
{
	private static async Task HandleSearchContentAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		string query = request.QueryString["q"] ?? string.Empty;
		string category = request.QueryString["category"] ?? "mod";
		string gameVersion = request.QueryString["gameVersion"] ?? string.Empty;
		string loader = request.QueryString["loader"] ?? string.Empty;
		string source = request.QueryString["source"] ?? "modrinth";
		// v1.6.7：列表分页与排序。只接受白名单值，非法值回落默认，避免把原始串拼进上游 URL。
		int pageOffset = 0;
		if (int.TryParse(request.QueryString["offset"], out int requestedOffset))
		{
			pageOffset = Math.Clamp(requestedOffset, 0, 10000);
		}
		int pageLimit = 24;
		if (int.TryParse(request.QueryString["limit"], out int requestedLimit))
		{
			pageLimit = Math.Clamp(requestedLimit, 1, 50);
		}
		string sort = (request.QueryString["sort"] ?? string.Empty).Trim().ToLowerInvariant();
		if (sort != "downloads" && sort != "updated" && sort != "newest" && sort != "relevance")
		{
			sort = string.Empty;
		}
		// 空 query 不再直接返回空列表：前端把它当作「当前版本热门」浏览模式，
		// 由各内容服务用 index=downloads 取热门项目（搜索框留空时也有内容可看）。
		bool popular = string.IsNullOrWhiteSpace(query);

		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
		AppConfig config = LoadConfig();
		try
		{
			switch (category.ToLowerInvariant())
			{
				case "modpack":
				{
					List<ModpackProject> packs = await new ModrinthModpackService(Outbound.Api).SearchAsync(query, gameVersion, cts.Token, pageOffset, pageLimit, sort);
					// modpack 当前只走 Modrinth；保留 source 字段以便前端统一处理
					string packSource = "modrinth";
					foreach (ModpackProject p in packs)
					{
						// Phase 2：把上游 iconUrl 注册到 ContentIconService 可信映射。
						// 前端只看到 source/category/id 三元组，绝不直接拿到上游 URL。
						ContentIconService.Default.RegisterTrustedUrl(packSource, "modpack", p.ProjectId, p.IconUrl);
					}
					await WriteJsonAsync(response, 200, new
					{
						offset = pageOffset,
						limit = pageLimit,
						hasMore = packs.Count >= pageLimit,
						results = packs.Select(p => new
						{
							id = p.ProjectId,
							title = p.Title,
							desc = p.Description,
							author = p.Author,
							downloads = p.Downloads,
							category,
							source = packSource,
							versions = p.Categories,
							loaders = new string[0],
							websiteUrl = p.WebsiteUrl,
							// Phase 2：仅向前端暴露可信标识；上游 iconUrl 不再透传给 DOM。
							// 客户端只能从 id/source/category 构造 /api/content/icon 本地端点。
							iconUrl = (string.IsNullOrEmpty(p.IconUrl)) ? string.Empty : ("/api/content/icon?source=" + packSource + "&category=modpack&projectId=" + Uri.EscapeDataString(p.ProjectId)),
						})
					});
					return;
				}
				case "shader":
				case "resourcepack":
				{
					ResourceContentKind kind = category.Equals("shader", StringComparison.OrdinalIgnoreCase)
						? ResourceContentKind.Shader
						: ResourceContentKind.ResourcePack;
					List<ResourceContentProject> projects = await new ResourceContentService(Outbound.Api).SearchAsync(query, gameVersion, kind, cts.Token, pageOffset, pageLimit, sort);
					// 光影/资源包目前由 Modrinth 提供；保留 source 字段以便前端统一处理
					string resSource = "modrinth";
					foreach (ResourceContentProject p in projects)
					{
						ContentIconService.Default.RegisterTrustedUrl(resSource, category, p.ProjectId, p.IconUrl);
					}
					await WriteJsonAsync(response, 200, new
					{
						offset = pageOffset,
						limit = pageLimit,
						hasMore = projects.Count >= pageLimit,
						results = projects.Select(p => new
						{
							id = p.ProjectId,
							title = p.Title,
							desc = p.Description,
							author = p.Author,
							downloads = p.Downloads,
							category,
							source = resSource,
							versions = new string[0],
							loaders = new string[0],
							websiteUrl = p.WebsiteUrl,
							iconUrl = (string.IsNullOrEmpty(p.IconUrl)) ? string.Empty : ("/api/content/icon?source=" + resSource + "&category=" + category + "&projectId=" + Uri.EscapeDataString(p.ProjectId)),
						})
					});
					return;
				}
				default:
				{
					string modSource = source.Equals("curseforge", StringComparison.OrdinalIgnoreCase) ? "curseforge" : "modrinth";
					if (popular && modSource == "curseforge")
					{
						// CurseForge 的搜索接口没有可靠的「空查询按下载量」模式；
						// 与其返回假空态，不如给前端一个可执行的提示：输入关键词或切到 Modrinth。
						await WriteJsonAsync(response, 400, new
						{
							ok = false,
							code = "content.query-required",
							results = new object[0],
							error = "CurseForge 浏览热门需要关键词，请切到 Modrinth 查看当前版本热门。"
						});
						return;
					}
					ModSearchRequest req = new ModSearchRequest
					{
						Source = modSource == "curseforge" ? ModSource.CurseForge : ModSource.Modrinth,
						Query = query,
						MinecraftVersion = gameVersion,
						Loader = loader,
						Limit = pageLimit,
						Offset = pageOffset,
						Sort = sort,
						CurseForgeApiKey = config?.CurseForgeApiKey ?? string.Empty
					};
					List<ModSearchResult> results = await new ModContentService(Outbound.Api).SearchAsync(req, cts.Token);
					foreach (ModSearchResult m in results)
					{
						// Phase 2：注册上游 iconUrl 到可信映射（仅 modrinth 当前可达，
						// curseforge 主机未实测故即使注册了也只会在 IsAllowedHost 阶段被拒）。
						ContentIconService.Default.RegisterTrustedUrl(modSource, "mod", m.ProjectId, m.IconUrl);
					}
					await WriteJsonAsync(response, 200, new
					{
						offset = pageOffset,
						limit = pageLimit,
						hasMore = results.Count >= pageLimit,
						results = results.Select(m => new
						{
							id = m.ProjectId,
							title = m.Title,
							desc = m.Description,
							author = m.Author,
							downloads = m.Downloads,
							category,
							source = modSource,
							versions = m.GameVersions,
							loaders = m.Categories.Where(c => ModLoaderInfo.SupportedKinds.Any(k => k.ToString().Equals(c, StringComparison.OrdinalIgnoreCase))).ToArray(),
							websiteUrl = m.WebsiteUrl,
							iconUrl = (string.IsNullOrEmpty(m.IconUrl)) ? string.Empty : ("/api/content/icon?source=" + modSource + "&category=mod&projectId=" + Uri.EscapeDataString(m.ProjectId)),
						})
					});
					return;
				}
			}
		}
		catch (CurseForgeKeyRequiredException ex)
		{
			// S9：缺 Key 是可预期的配置缺失，不能混进"上游故障 502"。
			// 400 + 稳定 code，前端据此引导"去设置填 Key / 切回 Modrinth"。
			await WriteJsonAsync(response, 400, new
			{
				ok = false,
				code = CurseForgeKeyRequiredException.ErrorCode,
				results = new object[0],
				error = ex.Message
			});
		}
		catch (Exception ex)
		{
			Debug.WriteLine($"[LocalApi] content search error: {ex.Message}");
			// 区分"无结果"与"上游故障"：错误时返回 error 字段与空 results，
			// 前端不再据此显示"假装成功"的 mock 数据。
			await WriteJsonAsync(response, 502, new { results = new object[0], error = ex.Message });
		}
	}
}
