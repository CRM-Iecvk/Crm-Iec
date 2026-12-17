import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { DB_PATH, HOST, PORT } from './src/config.js';
import { initDatabase } from './src/db.js';
import { sendError, serveStatic } from './src/http.js';
import { handleApiRequest } from './src/routes.js';

export function createAppServer({ dbPath = DB_PATH } = {}) {
  const db = initDatabase(dbPath);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

      if (url.pathname.startsWith('/api/')) {
        await handleApiRequest(db, req, res, url);
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendError(res, 405, 'Método não permitido.');
        return;
      }

      serveStatic(req, res, url.pathname);
    } catch (err) {
      const status = err?.statusCode || 500;
      const msg = status >= 500 ? 'Erro interno do servidor.' : err.message;
      if (status >= 500) {
        console.error('[Portal IECVK] Erro inesperado:', err);
      }
      if (!res.headersSent) {
        sendError(res, status, msg);
      }
    }
  });

  server.on('close', () => {
    try {
      db.close();
    } catch {
      // ignora fechamento duplicado
    }
  });

  return { server, db };
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  const { server } = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`\n  Portal IECVK • Gestão 2027`);
    console.log(`  Servidor rodando em http://${HOST}:${PORT}\n`);
  });
}
