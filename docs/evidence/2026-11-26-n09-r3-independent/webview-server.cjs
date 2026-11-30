const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const [rootArg, evidence, tag] = process.argv.slice(2);
const root = path.resolve(rootArg);
const scenarios = [
  { label: 'fast', tasks: 80, versions: 140, status: 200 },
  { label: 'slow-versions', tasks: 80, versions: 10000, status: 200 },
  { label: 'slow-tasks', tasks: 10000, versions: 80, status: 200 },
  { label: 'offline-versions', tasks: 80, versions: 260, status: 502 },
];
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
let active = null, completed = 0;
const log = (type, value) => fs.appendFileSync(path.join(evidence, tag + '-events.ndjson'),
  JSON.stringify({ ts: new Date().toISOString(), type, ...value }) + '\n');
const send = (res, status, content, contentType) => {
  res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
  res.end(content);
};
const json = (res, data, status = 200) => send(res, status, JSON.stringify(data), 'application/json; charset=utf-8');
const tasks = { tasks: [{ id: 'qa-task', versionId: 'qa-task-marker', status: 'completed', progress: 100 }] };
const offline = { error: 'QA versions offline marker' };
const versions = { versions: [{ id: 'qa-remote-marker', type: 'release', installed: false }, { id: '1.21.1', type: 'release', installed: true }] };
const local = { local: ['1.21.1'] };

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://127.0.0.1/').pathname;
    if (pathname === '/qa-observer.js') return send(res, 200, fs.readFileSync(path.join(evidence, 'webview-observer.js')), mime['.js']);
    if (pathname === '/qa/begin' && req.method === 'POST') {
      const n = +req.headers['x-sample'];
      if (!Number.isInteger(n) || n < 1 || n > 20) return json(res, { error: 'invalid sample' }, 400);
      active = { n, ...scenarios[(n - 1) % scenarios.length] };
      log('begin', active);
      return json(res, active);
    }
    if (pathname === '/qa/result' && req.method === 'POST') {
      const parts = [];
      for await (const part of req) parts.push(part);
      const row = JSON.parse(Buffer.concat(parts));
      if (!active || row.n !== active.n || row.n !== completed + 1) throw Error('out of order');
      log('sample', row);
      active = null;
      if (++completed === 20) log('complete', { count: completed });
      return json(res, { recorded: completed });
    }
    if (pathname.startsWith('/api/')) {
      const snapshot = active;
      if (snapshot && ['/api/versions/remote', '/api/downloads', '/api/versions'].includes(pathname)) {
        const status = pathname === '/api/versions/remote' ? snapshot.status : 200;
        const wait = pathname === '/api/downloads' ? snapshot.tasks : pathname === '/api/versions/remote' ? snapshot.versions : 0;
        const started = performance.now();
        log('request', { n: snapshot.n, pathname, status, wait });
        setTimeout(() => {
          log('response', { n: snapshot.n, pathname, status, ms: performance.now() - started });
          json(res, pathname === '/api/downloads' ? tasks : pathname === '/api/versions' ? local : status === 200 ? versions : offline, status);
        }, wait);
        return;
      }
      const defaults = {
        '/api/health': { ok: true }, '/api/state': { config: { playerName: 'QA fixture' }, instances: [], accounts: [], java: [] }, '/api/status': { ok: true, instances: [], accounts: [], downloadSource: 'official' },
        '/api/instances': { instances: [] }, '/api/accounts': { accounts: [] },
        '/api/stats': {}, '/api/config': {}, '/api/versions': local,
        '/api/versions/remote': versions, '/api/downloads': tasks,
      };
      if (!(pathname in defaults)) log('other-route', { pathname, method: req.method });
      return json(res, defaults[pathname] || {});
    }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(root + path.sep)) return send(res, 403, 'outside fixture root', 'text/plain');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'missing fixture asset', 'text/plain');
    const body = pathname === '/' ? fs.readFileSync(file, 'utf8').replace('</body>', '<script src="/qa-observer.js"></script></body>') : fs.readFileSync(file);
    return send(res, 200, body, mime[path.extname(file)] || 'application/octet-stream');
  } catch (error) {
    log('error', { message: error.message });
    if (!res.headersSent) json(res, { error: error.message }, 500);
    else res.end();
  }
});
server.listen(48123, '127.0.0.1', () => log('listen', { root, tag, pid: process.pid }));
setTimeout(() => server.close(), 240000).unref();


