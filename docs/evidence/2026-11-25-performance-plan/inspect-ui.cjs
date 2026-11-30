const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.cwd();
const ui = relative => path.join(root, 'ui', relative);
const read = relative => fs.readFileSync(ui(relative), 'utf8');
const size = relative => ({ path: relative, bytes: fs.statSync(ui(relative)).size });
const MiB = 1024 * 1024;

async function inspectImport(fileBytes, rejectBegin) {
  const events = [];
  let received = 0;
  const sandbox = {
    SG: {},
    document: { querySelector: () => null },
    location: { protocol: 'http:' },
    btoa,
    setTimeout,
    fetch: async (url, request) => {
      const endpoint = url.split('/').pop();
      const body = JSON.parse(request.body);
      switch (endpoint) {
        case 'upload-begin':
          events.push({ endpoint, declaredBytes: body.sizeBytes });
          if (rejectBegin) {
            return { ok: false, status: 400, json: async () => ({ error: 'fixture rejection' }) };
          }
          return { ok: true, json: async () => ({ ok: true, uploadId: 'fixture', chunkBytes: 2 * MiB }) };
        case 'upload-chunk': {
          const bytes = Buffer.from(body.dataBase64, 'base64').length;
          if (body.offset !== received) throw new Error('Unexpected offset');
          received += bytes;
          events.push({ endpoint, bytes });
          return { ok: true, json: async () => ({ ok: true, received }) };
        }
        case 'upload-finish':
          events.push({ endpoint });
          return { ok: true, json: async () => ({ ok: true, instanceId: 'fixture' }) };
        default:
          throw new Error('Unexpected fixture URL: ' + url);
      }
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const name of ['js/api-mock.js', 'js/api.js']) {
    vm.runInContext(read(name), sandbox, { filename: name });
  }

  const payload = new Blob([new Uint8Array(fileBytes)]);
  const file = {
    name: 'fixture.mrpack',
    size: payload.size,
    async arrayBuffer() {
      events.push({ event: 'read-entire-file', bytes: payload.size });
      return payload.arrayBuffer();
    },
    slice(start, end) {
      events.push({ event: 'read-slice', bytes: end - start });
      return payload.slice(start, end);
    },
  };
  let rejected = false;
  try {
    await sandbox.SG.api.importInstanceChunked(file, 'fixture-operation');
  } catch (error) {
    if (!rejectBegin || !error.message.startsWith('fixture rejection')) throw error;
    rejected = true;
  }
  if (rejectBegin !== rejected || (!rejected && received !== fileBytes) || (rejected && received !== 0)) {
    throw new Error('Unexpected fixture outcome');
  }
  const begin = events.findIndex(event => event.endpoint === 'upload-begin');
  if (begin < 0) throw new Error('Missing begin request');
  const bytesReadBeforeBegin = events.slice(0, begin).reduce((sum, event) => sum + (event.bytes || 0), 0);
  const fullFileRead = events.some(event => event.event === 'read-entire-file');
  return { fileBytes, fixtureRejected: rejected, received, bytesReadBeforeBegin, fullFileRead, events };
}

async function main() {
  const html = read('index.html');
  const scripts = Array.from(html.matchAll(/<script\s+src="([^"]+)"/g), match => size(match[1]));
  const styles = Array.from(html.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g), match => size(match[1]));
  if (scripts.length === 0 || styles.length === 0) throw new Error('No entry assets matched');
  const importCases = [await inspectImport(18 * MiB, false), await inspectImport(25 * MiB, true)];
  const boundedReadPass = importCases.every(result => result.bytesReadBeforeBegin === 0 && !result.fullFileRead);
  process.stdout.write(JSON.stringify({
    scripts,
    scriptBytes: scripts.reduce((sum, item) => sum + item.bytes, 0),
    styles,
    styleBytes: styles.reduce((sum, item) => sum + item.bytes, 0),
    hero: size('assets/hero-mascot.png'),
    importCases,
    boundedReadPass,
  }, null, 2) + '\n');
  process.exitCode = boundedReadPass ? 0 : 2;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
