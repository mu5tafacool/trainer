// Static file server for tests and local use: the repo root, no caching, many parallel connections.
// Usage: node dev/tools/serve.cjs [port] [lan]   (default 8765, this computer only; 'lan' also serves other devices on the
// same network, over http, so no service worker or install there)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = Number(process.argv[2] || process.env.TRAINER_PORT || 8765);
const LAN = process.argv[3] === 'lan';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.cjs': 'text/javascript',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.wasm': 'application/wasm',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream', '.md': 'text/plain; charset=utf-8' };

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
});
server.keepAliveTimeout = 30000;
server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', 1024, () => {
  const hosts = ['127.0.0.1'].concat(LAN ? Object.values(require('node:os').networkInterfaces()).flat()
    .filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address) : []);
  console.log('serving ' + ROOT + ' on ' + hosts.map((h) => 'http://' + h + ':' + PORT).join('  '));
});
