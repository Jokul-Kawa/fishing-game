// 零依赖静态服务（带 Gzip 压缩与资源缓存），供手机局域网 / 公网隧道流畅试玩
// 用法：node tools/serve.mjs [端口=8080]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';

const PORT = parseInt(process.argv[2] || process.env.PORT || '8080', 10);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
const gzCache = new Map(); // 缓存热资源 gzip 结果，手机重连秒开

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.resolve(ROOT, rel);
  if (!full.startsWith(ROOT)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not Found'); return; }
    const ext = path.extname(full).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    const isAsset = rel.startsWith('assets/') || rel.startsWith('js/vendor/');
    const cacheCtrl = isAsset ? 'public, max-age=86400' : 'no-cache';
    const canGz = /\.(html|js|css|json|svg)$/.test(ext) && /\bgzip\b/i.test(req.headers['accept-encoding'] || '');
    if (canGz) {
      const key = full + ':' + st.mtimeMs;
      let buf = gzCache.get(key);
      if (!buf) {
        buf = zlib.gzipSync(fs.readFileSync(full), { level: 6 });
        if (gzCache.size > 90) gzCache.clear();
        gzCache.set(key, buf);
      }
      res.writeHead(200, { 'Content-Type': mime, 'Content-Encoding': 'gzip', 'Cache-Control': cacheCtrl, 'Content-Length': buf.length });
      res.end(buf);
    } else {
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': cacheCtrl, 'Content-Length': st.size });
      fs.createReadStream(full).pipe(res);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[静水垂钓] 服务已启动: http://127.0.0.1:${PORT}/`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal && !ni.address.startsWith('169.254.')) {
        console.log(`  局域网/直连 (${name}): http://${ni.address}:${PORT}/`);
      }
    }
  }
});
