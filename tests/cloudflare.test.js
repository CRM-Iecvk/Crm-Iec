import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../functions/api/[[path]].js';

/**
 * Adaptador fiel da API do Cloudflare D1 sobre node:sqlite em memória
 * para testar functions/api/[[path]].js localmente com 100% de precisão.
 */
function createMockD1() {
  const rawDb = new DatabaseSync(':memory:');
  rawDb.exec('PRAGMA foreign_keys = ON;');

  function makeStatement(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) {
        return makeStatement(sql, args);
      },
      async first() {
        const stmt = rawDb.prepare(sql);
        const row = stmt.get(...params);
        return row ?? null;
      },
      async all() {
        const stmt = rawDb.prepare(sql);
        const results = stmt.all(...params);
        return { results, success: true, meta: {} };
      },
      async run() {
        const stmt = rawDb.prepare(sql);
        const info = stmt.run(...params);
        return {
          success: true,
          meta: {
            last_row_id: Number(info.lastInsertRowid ?? 0),
            changes: Number(info.changes ?? 0)
          }
        };
      }
    };
  }

  return {
    prepare(sql) {
      return makeStatement(sql);
    },
    async batch(statements) {
      const results = [];
      for (const s of statements) {
        results.push(await s.run());
      }
      return results;
    },
    close() {
      rawDb.close();
    }
  };
}

const d1 = createMockD1();
const env = {
  DB: d1,
  ADMIN_NAME: 'Admin Cloudflare',
  ADMIN_EMAIL: 'admin@iecvk.org.br',
  ADMIN_PASSWORD: 'cf-admin-2027'
};

test.after(() => d1.close());

async function callCf(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const reqHeaders = new Headers(headers);
  if (cookie) reqHeaders.set('Cookie', cookie);
  let payload = body;
  if (body && !(body instanceof FormData) && typeof body === 'object') {
    reqHeaders.set('Content-Type', 'application/json');
    payload = JSON.stringify(body);
  }
  const req = new Request(`https://portal-iecvk.pages.dev${path}`, {
    method,
    headers: reqHeaders,
    body: method === 'GET' || method === 'HEAD' ? undefined : payload
  });
  return onRequest({ request: req, env });
}

test('CF Pages Function: retorna 503 informativo se binding DB não existir', async () => {
  const req = new Request('https://portal-iecvk.pages.dev/api/dashboard');
  const res = await onRequest({ request: req, env: {} });
  assert.equal(res.status, 503);
  const data = await res.json();
  assert.match(data.error, /DB/);
});

test('CF Pages Function: auto-inicializa D1 100% zerado (sem dados de exemplo) e faz login do Admin Geral', async () => {
  const loginRes = await callCf('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@iecvk.org.br', password: 'cf-admin-2027' }
  });
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes('iecvk_session=') && setCookie.includes('Secure'));
  const adminCookie = setCookie.split(';')[0];

  const dashRes = await callCf('/api/dashboard', { cookie: adminCookie });
  assert.equal(dashRes.status, 200);
  const dash = await dashRes.json();
  assert.equal(dash.events.length, 0);
  assert.equal(dash.recentMinutes.length, 0);
  assert.equal(dash.latestNotice, null);
});

test('CF Pages Function: conta pessoal vê tudo compartilhado, mas não edita nem exclui lançamento alheio', async () => {
  const regA = await callCf('/api/auth/register', {
    method: 'POST',
    body: { name: 'Ana Paula', email: 'ana@iecvk.org.br', password: 'ana2027' }
  });
  assert.equal(regA.status, 201);
  const cookieA = regA.headers.get('set-cookie').split(';')[0];

  const regB = await callCf('/api/auth/register', {
    method: 'POST',
    body: { name: 'Pedro Costa', email: 'pedro@iecvk.org.br', password: 'pedro2027' }
  });
  assert.equal(regB.status, 201);
  const cookieB = regB.headers.get('set-cookie').split(';')[0];

  // Ana cria evento
  const evRes = await callCf('/api/agenda', {
    method: 'POST',
    cookie: cookieA,
    body: { title: 'Vigília de Oração', event_date: '2027-04-10', event_time: '21:00', location: 'Templo' }
  });
  assert.equal(evRes.status, 201);
  const ev = (await evRes.json()).item;

  // Pedro vê o evento de Ana
  const listB = await (await callCf('/api/agenda', { cookie: cookieB })).json();
  assert.ok(listB.items.some((x) => x.id === ev.id && x.created_by_name === 'Ana Paula'));

  // Pedro NÃO pode editar nem excluir
  const editB = await callCf(`/api/agenda/${ev.id}`, {
    method: 'PUT',
    cookie: cookieB,
    body: { title: 'Editado', event_date: '2027-04-10', event_time: '22:00', location: 'Templo' }
  });
  assert.equal(editB.status, 403);

  const delB = await callCf(`/api/agenda/${ev.id}`, { method: 'DELETE', cookie: cookieB });
  assert.equal(delB.status, 403);

  // Ana edita e o Admin Geral exclui
  const editA = await callCf(`/api/agenda/${ev.id}`, {
    method: 'PUT',
    cookie: cookieA,
    body: { title: 'Vigília de Oração (Confirmada)', event_date: '2027-04-10', event_time: '21:00', location: 'Templo' }
  });
  assert.equal(editA.status, 200);

  const adminLogin = await callCf('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@iecvk.org.br', password: 'cf-admin-2027' }
  });
  const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];
  const delAdmin = await callCf(`/api/agenda/${ev.id}`, { method: 'DELETE', cookie: adminCookie });
  assert.equal(delAdmin.status, 200);
});

test('CF Pages Function: upload multipart de PDF em chunks no D1 + entrega privada', async () => {
  const adminLogin = await callCf('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@iecvk.org.br', password: 'cf-admin-2027' }
  });
  const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];

  const fd = new FormData();
  fd.set('title', 'Ata 003 • Assembleia');
  fd.set('meeting_date', '2027-04-02');
  fd.set('meeting_type', 'Ordinária');
  fd.set('agenda', 'Prestação de contas');
  fd.set('pdf', new File([new TextEncoder().encode('%PDF-1.4\n%%EOF\n')], 'ata003.pdf', { type: 'application/pdf' }));

  const upRes = await callCf('/api/minutes', { method: 'POST', cookie: adminCookie, body: fd });
  assert.equal(upRes.status, 201);
  const minute = (await upRes.json()).item;
  assert.ok(minute.file_id);

  // Bloqueado sem autenticação
  const unauth = await callCf(`/api/files/${minute.file_id}`);
  assert.equal(unauth.status, 401);

  // Entregue com autenticação
  const okFile = await callCf(`/api/files/${minute.file_id}`, { cookie: adminCookie });
  assert.equal(okFile.status, 200);
  assert.equal(okFile.headers.get('content-type'), 'application/pdf');
});

test('CF Pages Function: cadastra membro da Diretoria com cargo livre (sem grupo pré-selecionado)', async () => {
  const adminLogin = await callCf('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@iecvk.org.br', password: 'cf-admin-2027' }
  });
  const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];

  const fd = new FormData();
  fd.set('name', 'José Almeida');
  fd.set('year', '2027');
  fd.set('role_title', 'Tesoureiro Geral');

  const res = await callCf('/api/directory', { method: 'POST', cookie: adminCookie, body: fd });
  assert.equal(res.status, 201);
  const member = (await res.json()).item;
  assert.equal(member.name, 'José Almeida');
  assert.equal(member.role_title, 'Tesoureiro Geral');
  assert.equal(member.group_name, '');
});

test('CF Pages Function: membro comum pode publicar comunicado; outro membro vê mas não edita/exclui', async () => {
  const loginA = await callCf('/api/auth/login', {
    method: 'POST',
    body: { email: 'ana@iecvk.org.br', password: 'ana2027' }
  });
  const cookieA = loginA.headers.get('set-cookie').split(';')[0];

  const loginB = await callCf('/api/auth/login', {
    method: 'POST',
    body: { email: 'pedro@iecvk.org.br', password: 'pedro2027' }
  });
  const cookieB = loginB.headers.get('set-cookie').split(';')[0];

  const createRes = await callCf('/api/notices', {
    method: 'POST',
    cookie: cookieA,
    body: {
      subject: 'Ensaio extra do louvor',
      notice_date: '2026-12-20',
      audience: 'Liderança e Diretoria Geral',
      message: 'Nosso ensaio será às 18h no templo.'
    }
  });
  assert.equal(createRes.status, 201);
  const notice = (await createRes.json()).item;
  assert.equal(notice.author_label, 'Ana Paula');

  // Pedro vê o comunicado, mas não consegue editar nem excluir
  const listB = await (await callCf('/api/notices', { cookie: cookieB })).json();
  assert.ok(listB.items.some((n) => n.id === notice.id));

  const delB = await callCf(`/api/notices/${notice.id}`, { method: 'DELETE', cookie: cookieB });
  assert.equal(delB.status, 403);

  // Ana consegue excluir o próprio comunicado
  const delA = await callCf(`/api/notices/${notice.id}`, { method: 'DELETE', cookie: cookieA });
  assert.equal(delA.status, 200);
});
