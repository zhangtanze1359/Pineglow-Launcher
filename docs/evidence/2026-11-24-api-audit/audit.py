"""前后端 API 对应审计（逐行解析版）。"""
import glob
import re

ROUTING = 'dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Routing.cs'

api_src = open('ui/js/api.js', encoding='utf-8').read()
routing_src = open(ROUTING, encoding='utf-8').read()

# ---------- 前端 ----------
frontend = set()
for m in re.finditer(r"\b(_req|_post|_delete)\(\s*'([^']+)'", api_src):
    method = {'_req': 'GET', '_post': 'POST', '_delete': 'DELETE'}[m.group(1)]
    frontend.add((method, m.group(2)))

# ---------- 后端：每条 r.Add(ApiRoute.Exact 一行 ----------
backend = set()
for line in routing_src.splitlines():
    line = line.strip()
    if 'ApiRoute.Exact(' not in line:
        continue
    mm = re.match(r'r\.Add\(ApiRoute\.Exact\("(\w+)",\s*\d+,\s*"', line)
    if not mm:
        continue
    method = mm.group(1).upper()
    segs = re.findall(r'\(\d+,\s*"([^"]+)"\)', line)
    if segs:
        backend.add((method, tuple(segs)))

print(f'后端路由: {len(backend)} 条')
print(f'前端静态调用: {len(frontend)} 处')
print()


def segs_of(path):
    return tuple(p for p in path.split('/') if p)


print('=== 前端调用 → 后端匹配 ===')
unmatched = []
for (method, path) in sorted(frontend):
    segs = segs_of(path)
    if not segs or segs[0] != 'api':
        continue
    body = segs[1:]
    # 前端含 ${...} / ' + ' 拼接的动态段：把含非 [a-z-] 字符的段视为参数位
    norm = tuple('<p>' if not re.fullmatch(r'[a-z0-9-]+', s) else s for s in body)
    hit = False
    for (bm, bs) in backend:
        if bm != method or len(bs) != len(norm):
            continue
        if all(b == n or n == '<p>' for b, n in zip(bs, norm)):
            hit = True
            break
    if not hit:
        unmatched.append((method, path))

if unmatched:
    print(f'!! 前端调用但后端无匹配（{len(unmatched)}）:')
    for m, p in sorted(unmatched):
        print(f'   {m:6} {p}')
else:
    print('前端全部调用都有后端路由 ✔')

print()
print('=== 后端路由 → 前端引用（其他 JS 文件也查）===')
other_js = ''
for f in glob.glob('ui/js/*.js') + glob.glob('ui/tests/*.cjs'):
    if not f.endswith('api.js'):
        other_js += open(f, encoding='utf-8').read()

never = []
for (bm, bs) in sorted(backend):
    distinctive = [s for s in bs if s not in ('instances', 'mods', 'saves')]
    probe = distinctive[-1] if distinctive else bs[-1]
    if probe not in api_src and probe not in other_js:
        never.append((bm, '/'.join(bs)))

if never:
    print(f'后端有路由但前端从未引用（{len(never)}）:')
    for m, p in sorted(never):
        print(f'   {m:6} /api/{p}')
else:
    print('后端全部路由都能在前端找到引用 ✔')
