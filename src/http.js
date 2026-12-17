import fs from 'node:fs';
import path from 'node:path';
import { PUBLIC_DIR } from './config.js';
import { readRawBody } from './multipart.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

export function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(body);
}

export function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

export async function parseJsonBody(req) {
  const raw = await readRawBody(req, 1024 * 1024); // 1 MB JSON limit
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    const err = new Error('JSON inválido no corpo da requisição.');
    err.statusCode = 400;
    throw err;
  }
}

export function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relative);

  // Bloqueia path traversal fora de PUBLIC_DIR
  if (!resolved.startsWith(path.resolve(PUBLIC_DIR))) {
    sendError(res, 403, 'Acesso negado.');
    return;
  }

  let target = resolved;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // Fallback SPA para rotas desconhecidas sem extensão
    if (!path.extname(relative)) {
      target = path.join(PUBLIC_DIR, 'index.html');
    } else {
      sendError(res, 404, 'Arquivo não encontrado.');
      return;
    }
  }

  const ext = path.extname(target).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(target);
  res.writeHead(200, {
    'Content-Type': mime,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
  });
  res.end(content);
}
