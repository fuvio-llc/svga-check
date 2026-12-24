// Serves the docs folder on this machine only, to try the web page: npm run site
import { createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../docs', import.meta.url));
const port = Number(process.env.PORT ?? 8123);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
  if (!file.startsWith(root + sep)) return void response.writeHead(404).end();
  createReadStream(file)
    .on('open', () => response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }))
    .on('error', () => response.writeHead(404).end())
    .pipe(response);
});
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
