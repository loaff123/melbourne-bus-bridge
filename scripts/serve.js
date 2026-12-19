import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const base = '/melbourne-bus-bridge/';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};
export function serve(port = 3000, host = '0.0.0.0') {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/' || url.pathname === base.slice(0, -1)) {
      res.writeHead(302, { location: base });
      return res.end();
    }
    const name = url.pathname.slice(base.length) || 'index.html';
    try {
      if (!url.pathname.startsWith(base) || !/^[a-zA-Z0-9.-]+$/.test(name) || !types[path.extname(name)])
        throw Error();
      const data = await readFile(new URL('../dist/' + name, import.meta.url));
      res.writeHead(200, { 'Content-Type': types[path.extname(name)], 'Cache-Control': 'no-store' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  }).listen(port, host);
}
if (import.meta.main) {
  const port = Number(process.env.PORT || 3000);
  serve(port).on('listening', () => console.log('Serving http://localhost:' + port + base));
}
