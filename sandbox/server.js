'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Store } = require('./store');
const { handleApi, currentUser } = require('./api');

const ROOT = path.resolve(__dirname, '..');
const STATIC_DIR = path.join(ROOT, 'static');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

async function serveStatic(req, res, pathname) {
  const relative = pathname === '/static/index.html' ? 'index.html' : pathname.replace(/^\/static\//, '');
  const candidate = path.resolve(STATIC_DIR, relative);
  if (!candidate.startsWith(`${STATIC_DIR}${path.sep}`)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  try {
    const stat = await fs.stat(candidate);
    if (!stat.isFile()) throw Object.assign(new Error('Not found'), { code: 'ENOENT' });
    const body = await fs.readFile(candidate);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(candidate).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    res.end('Not found');
  }
}

async function createSandboxServer(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, 'data');
  const seedDir = options.seedDir || path.join(ROOT, 'uploads');
  const store = await new Store({ dataDir, seedDir }).init();
  const sessions = new Map();
  const ctx = { store, sessions };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://kadastr.invalid');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad request');
        return;
      }

      if (pathname === '/api' || pathname.startsWith('/api/') || pathname === '/api.php' || pathname.startsWith('/api.php/')) {
        await handleApi(req, res, ctx);
        return;
      }

      if (!['GET', 'HEAD'].includes(String(req.method).toUpperCase())) {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method not allowed');
        return;
      }

      if (pathname === '/login') {
        res.writeHead(302, { Location: '/static/login.html', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }

      const isApplicationPage = pathname === '/' || pathname === '/index.php' || pathname === '/index.html' || pathname === '/static/index.html';
      if (isApplicationPage) {
        const user = await currentUser(ctx, req, res);
        if (!user) {
          res.writeHead(302, { Location: '/static/login.html', 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        await serveStatic(req, res, '/static/index.html');
        return;
      }

      if (pathname.startsWith('/static/')) {
        await serveStatic(req, res, pathname);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end('Not found');
    } catch (error) {
      console.error('[http]', error);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      }
      res.end('Internal server error');
    }
  });

  server.on('clientError', (error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });

  return { server, store, sessions, ctx };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  createSandboxServer().then(({ server }) => {
    server.listen(port, host, () => {
      console.log(`Kadastr sandbox listening on http://${host}:${port}`);
      console.log('Demo administrator: admin / admin123');
    });
    const shutdown = () => server.close(() => process.exit(0));
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { createSandboxServer };
