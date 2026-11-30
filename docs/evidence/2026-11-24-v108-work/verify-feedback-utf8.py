"""用 Python（真正的 UTF-8 客户端）重测反馈接口，排除 PowerShell 编码干扰。"""
import json
import re
import urllib.error
import urllib.request

API = 'http://127.0.0.1:48123'

import subprocess
# 启动产物（便携沙盒由外部脚本负责；这里假设已在跑）
html = urllib.request.urlopen(API + '/', timeout=15).read().decode('utf-8')
m = re.search(r'name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"', html)
token = m.group(1)


def post(path, body):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode('utf-8'),
                                 headers={'Content-Type': 'application/json; charset=utf-8',
                                          'X-Pineglow-Token': token}, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:200]


status, r = post('/api/feedback', {'message': '中文反馈测试：自动化验证', 'contact': 'qq@example.com'})
print(f'POST /api/feedback -> HTTP {status}')
print('  ok =', r.get('ok'))
print('  path =', r.get('path'))

if status == 200 and r.get('path'):
    content = open(r['path'], encoding='utf-8').read()
    print('  文件含中文原文:', '中文反馈测试' in content)
    print('  文件含联系方式:', 'qq@example.com' in content)
    print('  文件含版本 1.0.7:', '1.0.7' in content)
    # 展示反馈内容段
    idx = content.find('## 反馈内容')
    print()
    print(content[idx:idx + 120])
