// T-62 CDP 驱动：连接 WebView2 调试口做页面求值 / 截图 / 文件注入。
// 用法: node cdp.mjs evalfile <js文件> | shot <输出png> | setfiles <css选择器> <本地文件绝对路径>
import { readFileSync, writeFileSync } from 'node:fs';

const [mode, a1, a2] = process.argv.slice(2);

async function findPageWs() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch('http://127.0.0.1:9222/json/list');
      const list = await r.json();
      const pages = list.filter(t => t.type === 'page' && t.webSocketDebuggerUrl);
      const page = pages.find(t => (t.url || '').includes('48123')) || pages[0];
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error('CDP page target not found within 30s');
}

const wsUrl = await findPageWs();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let nextId = 1;
const pending = new Map();
const waiters = [];
function waitEvent(method, timeoutMs = 15000) {
  return new Promise((res) => {
    const w = { method, res };
    waiters.push(w);
    setTimeout(() => {
      const i = waiters.indexOf(w);
      if (i >= 0) { waiters.splice(i, 1); res(null); }
    }, timeoutMs);
  });
}
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method) {
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].method === msg.method) { waiters[i].res(msg.params); waiters.splice(i, 1); }
    }
  }
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(msg.error.message));
    else res(msg.result);
  }
};
function call(method, params = {}) {
  const id = nextId++;
  return new Promise((res, rej) => {
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

if (mode === 'evalfile') {
  const expr = readFileSync(a1, 'utf8');
  const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    console.log(JSON.stringify({ error: r.exceptionDetails.exception?.description || r.exceptionDetails.text }, null, 2));
    process.exitCode = 2;
  } else {
    console.log(JSON.stringify(r.result?.value ?? null, null, 2));
  }
} else if (mode === 'shot') {
  await call('Page.enable');
  const r = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const buf = Buffer.from(r.data, 'base64');
  writeFileSync(a1, buf);
  console.log(JSON.stringify({ shot: a1, bytes: buf.length }));
} else if (mode === 'pickclick') {
  // 真实点击导入按钮触发系统选择器，拦截后以 fixture 文件接受（选择器对话框本身不弹给用户）。
  await call('Page.enable');
  await call('Page.setInterceptFileChooserDialog', { enabled: true });
  const evP = waitEvent('Page.fileChooserOpened', 15000);
  await call('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(a1)})?.click()` });
  const ev = await evP;
  if (!ev) { console.log(JSON.stringify({ error: 'no fileChooserOpened within 15s', selector: a1 })); process.exitCode = 2; }
  else {
    await call('Page.handleFileChooser', { action: 'accept', files: [a2] });
    console.log(JSON.stringify({ picked: true, selector: a1, file: a2 }));
  }
} else if (mode === 'dialog') {
  await call('Page.enable');
  await call('Page.handleJavaScriptDialog', { accept: a1 !== 'dismiss' });
  console.log(JSON.stringify({ dialogHandled: a1 !== 'dismiss' }));
} else if (mode === 'clickxy') {
  const x = Number(a1), y = Number(a2);
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await new Promise(r => setTimeout(r, 80));
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  console.log(JSON.stringify({ clickedXY: [x, y] }));
} else if (mode === 'setfiles') {
  await call('DOM.enable');
  const doc = await call('DOM.getDocument', { depth: -1 });
  const q = await call('DOM.querySelector', { nodeId: doc.root.nodeId, selector: a1 });
  if (!q.nodeId) throw new Error('selector not found: ' + a1);
  await call('DOM.setFileInputFiles', { nodeId: q.nodeId, files: [a2] });
  console.log(JSON.stringify({ setfiles: a1, file: a2 }));
} else {
  console.error('unknown mode:', mode);
  process.exitCode = 1;
}
ws.close();
process.exit(process.exitCode || 0);
