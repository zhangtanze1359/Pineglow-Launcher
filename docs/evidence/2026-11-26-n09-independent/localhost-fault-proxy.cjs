'use strict';
const net = require('node:net');
const fs = require('node:fs');

const [flag] = process.argv.slice(2);
const server = net.createServer(client => {
  client.once('error', () => {});
  client.setTimeout(20000, () => client.destroy());
  let pending = Buffer.alloc(0);
  function initial(chunk) {
    pending = Buffer.concat([pending, chunk]);
    const end = pending.indexOf('\r\n\r\n');
    if (end < 0 && pending.length < 4096) return;
    client.removeListener('data', initial);
    const match = /^CONNECT ([a-z0-9.-]+):443 HTTP\/1\.[01]\r\n/i.exec(pending.toString('ascii'));
    const host = match?.[1];
    const mode = fs.existsSync(flag) ? fs.readFileSync(flag, 'utf8').trim() : 'offline';
    console.log(new Date().toISOString(), mode, host ?? 'unrecognized');
    if (host === 'bmclapi2.bangbang93.com' && mode === 'slow') return;
    if (host !== 'piston-meta.mojang.com' || mode !== 'slow') {
      client.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const upstream = net.connect({ host, port: 443 });
    upstream.once('error', () => client.destroy());
    client.once('close', () => upstream.destroy());
    upstream.once('connect', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (pending.length > end + 4) upstream.write(pending.subarray(end + 4));
      client.pipe(upstream).pipe(client);
    });
  }
  client.on('data', initial);
});
server.listen(48124, '127.0.0.1', () => console.log(new Date().toISOString(), 'ready 127.0.0.1:48124'));
setTimeout(() => process.exit(0), 210000);
