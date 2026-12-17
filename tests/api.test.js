import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iecvk-test-'));
process.env.IECVK_DB_PATH = path.join(tmpDir, 'test.sqlite');
process.env.IECVK_STORAGE_DIR = path.join(tmpDir, 'private');
process.env.ADMIN_NAME = 'Admin IECVK';
process.env.ADMIN_EMAIL = 'admin@iecvk.org.br';
process.env.ADMIN_PASSWORD = 'admin-secret-2027';

const { createAppServer } = await import('../server.js');

let server;
let baseUrl;

test.before(async () => {
  const app = createAppServer({ dbPath: process.env.IECVK_DB_PATH });
  server = app.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function loginAs(email, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  assert.equal(res.status, 200, `Login falhou para ${email}: ${JSON.stringify(data)}`);
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes('iecvk_session='), 'Cookie de sessão ausente');
  return { cookie: setCookie.split(';')[0], user: data.user };
}

async function registerPersonal(name, email, password) {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password })
  });
  const data = await res.json();
  assert.equal(res.status, 201, `Cadastro falhou para ${email}: ${JSON.stringify(data)}`);
  const setCookie = res.headers.get('set-cookie');
  return { cookie: setCookie.split(';')[0], user: data.user };
}

test('Bloqueia acesso não autenticado à API e aos arquivos privados', async () => {
  const r1 = await fetch(`${baseUrl}/api/dashboard`);
  assert.equal(r1.status, 401);

  const r2 = await fetch(`${baseUrl}/api/minutes`);
  assert.equal(r2.status, 401);

  const r3 = await fetch(`${baseUrl}/api/files/nao-existe`);
  assert.equal(r3.status, 401);
});

test('Banco inicial cria apenas o Administrador Geral e nasce 100% zerado (sem dados de exemplo)', async () => {
  const { cookie, user } = await loginAs('admin@iecvk.org.br', 'admin-secret-2027');
  assert.equal(user.role, 'pastor');

  const usersRes = await fetch(`${baseUrl}/api/users`, { headers: { Cookie: cookie } });
  assert.equal(usersRes.status, 200);
  const users = (await usersRes.json()).items;
  assert.equal(users.length, 1);
  assert.equal(users[0].email, 'admin@iecvk.org.br');

  const dash = await (await fetch(`${baseUrl}/api/dashboard`, { headers: { Cookie: cookie } })).json();
  assert.equal(dash.events.length, 0);
  assert.equal(dash.recentMinutes.length, 0);
  assert.equal(dash.latestNotice, null);
});

test('Informações são compartilhadas entre membros; outro membro vê mas NÃO consegue editar nem excluir', async () => {
  const { cookie: mariaCookie, user: maria } = await registerPersonal('Maria Silva', 'maria@iecvk.org.br', 'maria2027');
  const { cookie: joaoCookie } = await registerPersonal('João Santos', 'joao@iecvk.org.br', 'joao2027');

  // Maria lança um evento na Agenda e um Pedido de arte
  const evRes = await fetch(`${baseUrl}/api/agenda`, {
    method: 'POST',
    headers: { Cookie: mariaCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Culto de Jovens',
      event_date: '2027-03-22',
      event_time: '19:30',
      location: 'Templo'
    })
  });
  assert.equal(evRes.status, 201);
  const mariaEvent = (await evRes.json()).item;
  assert.equal(mariaEvent.created_by, maria.id);

  const artRes = await fetch(`${baseUrl}/api/art-requests`, {
    method: 'POST',
    headers: { Cookie: mariaCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Convite Culto de Jovens',
      deadline: '2027-03-20',
      ministry: 'Juventude',
      format: 'Feed',
      assignee: 'Comunicação',
      status: 'Recebido',
      briefing: 'Arte para divulgação.'
    })
  });
  assert.equal(artRes.status, 201);
  const mariaArt = (await artRes.json()).item;

  // Admin cria um comunicado e João (membro comum) consegue visualizar
  const { cookie: adminCookie0 } = await loginAs('admin@iecvk.org.br', 'admin-secret-2027');
  const noticeRes = await fetch(`${baseUrl}/api/notices`, {
    method: 'POST',
    headers: { Cookie: adminCookie0, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subject: 'Aviso Geral',
      notice_date: '2027-03-21',
      audience: 'Diretoria Geral',
      message: 'Comunicado compartilhado com todos.'
    })
  });
  assert.equal(noticeRes.status, 201);

  // João VÊ o evento de Maria, o pedido de arte de Maria e o comunicado compartilhado
  const joaoAgenda = (await (await fetch(`${baseUrl}/api/agenda`, { headers: { Cookie: joaoCookie } })).json()).items;
  assert.ok(joaoAgenda.some((e) => e.id === mariaEvent.id && e.created_by_name === 'Maria Silva'));

  const joaoNotices = (await (await fetch(`${baseUrl}/api/notices`, { headers: { Cookie: joaoCookie } })).json()).items;
  assert.equal(joaoNotices.length, 1);
  assert.equal(joaoNotices[0].subject, 'Aviso Geral');

  // João NÃO consegue EDITAR o evento de Maria -> 403
  const joaoEditEvent = await fetch(`${baseUrl}/api/agenda/${mariaEvent.id}`, {
    method: 'PUT',
    headers: { Cookie: joaoCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Alterado por João',
      event_date: '2027-03-22',
      event_time: '20:00',
      location: 'Templo'
    })
  });
  assert.equal(joaoEditEvent.status, 403);

  // João NÃO consegue alterar status (PATCH) do pedido de arte de Maria -> 403
  const joaoPatchArt = await fetch(`${baseUrl}/api/art-requests/${mariaArt.id}`, {
    method: 'PATCH',
    headers: { Cookie: joaoCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'Entregue' })
  });
  assert.equal(joaoPatchArt.status, 403);

  // João NÃO consegue EXCLUIR o evento de Maria -> 403
  const joaoDelEvent = await fetch(`${baseUrl}/api/agenda/${mariaEvent.id}`, {
    method: 'DELETE',
    headers: { Cookie: joaoCookie }
  });
  assert.equal(joaoDelEvent.status, 403);

  // Maria CONSEGUE editar e excluir o que ela mesma lançou -> 200
  const mariaEditOwn = await fetch(`${baseUrl}/api/agenda/${mariaEvent.id}`, {
    method: 'PUT',
    headers: { Cookie: mariaCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Culto de Jovens (Atualizado)',
      event_date: '2027-03-22',
      event_time: '19:30',
      location: 'Templo'
    })
  });
  assert.equal(mariaEditOwn.status, 200);

  const mariaDelOwn = await fetch(`${baseUrl}/api/agenda/${mariaEvent.id}`, {
    method: 'DELETE',
    headers: { Cookie: mariaCookie }
  });
  assert.equal(mariaDelOwn.status, 200);

  // Administrador Geral CONSEGUE editar e excluir o lançamento de Maria -> 200
  const { cookie: adminCookie } = await loginAs('admin@iecvk.org.br', 'admin-secret-2027');
  const adminPatchArt = await fetch(`${baseUrl}/api/art-requests/${mariaArt.id}`, {
    method: 'PATCH',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'Entregue' })
  });
  assert.equal(adminPatchArt.status, 200);

  const adminDelArt = await fetch(`${baseUrl}/api/art-requests/${mariaArt.id}`, {
    method: 'DELETE',
    headers: { Cookie: adminCookie }
  });
  assert.equal(adminDelArt.status, 200);
});

test('Upload e entrega privada de PDF de Ata + rejeição de arquivo inválido', async () => {
  const { cookie: adminCookie } = await loginAs('admin@iecvk.org.br', 'admin-secret-2027');

  // Rejeita arquivo falso como PDF
  const badForm = new FormData();
  badForm.set('title', 'Ata Inválida');
  badForm.set('meeting_date', '2027-03-25');
  badForm.set('meeting_type', 'Ordinária');
  badForm.set('agenda', 'Teste de validação');
  badForm.set('pdf', new Blob(['nao-e-um-pdf-valido'], { type: 'application/pdf' }), 'falso.pdf');

  const badRes = await fetch(`${baseUrl}/api/minutes`, {
    method: 'POST',
    headers: { Cookie: adminCookie },
    body: badForm
  });
  assert.equal(badRes.status, 400);

  // Envia PDF válido
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n', 'utf8');
  const okForm = new FormData();
  okForm.set('title', 'Ata 003 • Reunião de membros');
  okForm.set('meeting_date', '2027-03-25');
  okForm.set('meeting_type', 'Ordinária');
  okForm.set('agenda', 'Aprovação do orçamento');
  okForm.set('pdf', new Blob([validPdf], { type: 'application/pdf' }), 'ata003.pdf');

  const okRes = await fetch(`${baseUrl}/api/minutes`, {
    method: 'POST',
    headers: { Cookie: adminCookie },
    body: okForm
  });
  assert.equal(okRes.status, 201);
  const minute = (await okRes.json()).item;
  assert.ok(minute.file_id);

  // Sem sessão -> 401
  const unauthFile = await fetch(`${baseUrl}/api/files/${minute.file_id}`);
  assert.equal(unauthFile.status, 401);

  // Membro autenticado consegue visualizar o PDF compartilhado -> 200
  const { cookie: memberCookie } = await loginAs('maria@iecvk.org.br', 'maria2027');
  const authFile = await fetch(`${baseUrl}/api/files/${minute.file_id}`, {
    headers: { Cookie: memberCookie }
  });
  assert.equal(authFile.status, 200);
  assert.equal(authFile.headers.get('content-type'), 'application/pdf');
  assert.equal(authFile.headers.get('cache-control'), 'private, no-store');
});
