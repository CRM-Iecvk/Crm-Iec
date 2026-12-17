import fs from 'node:fs';
import {
  ALLOWED_VALUES,
  ROLES,
  ROLE_META,
  canDeleteRecord,
  canModifyRecord,
  canViewNotice,
  hasPermission
} from './config.js';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  cleanupExpiredSessions,
  createSession,
  deleteSession,
  getAuthenticatedUser,
  hashPassword,
  verifyPassword
} from './auth.js';
import { parseJsonBody, sendError, sendJson } from './http.js';
import { parseMultipartForm } from './multipart.js';
import { deletePrivateFile, getPrivateFile, savePrivateFile } from './storage.js';

function cleanStr(val, maxLen = 500) {
  return String(val ?? '').trim().slice(0, maxLen);
}

function isIsoDate(val) {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function isTime(val) {
  return /^\d{2}:\d{2}$/.test(val);
}

function requireAuth(db, req, res) {
  const user = getAuthenticatedUser(db, req);
  if (!user) {
    sendError(res, 401, 'Sessão expirada ou não autenticada. Faça login novamente.');
    return null;
  }
  return user;
}

function requirePerm(user, res, resource, action) {
  if (!hasPermission(user.role, resource, action)) {
    sendError(res, 403, 'Seu perfil não possui permissão para realizar esta ação.');
    return false;
  }
  return true;
}

function requireModifyPerm(user, res, resource, recordCreatedBy) {
  if (!canModifyRecord(user, resource, recordCreatedBy)) {
    sendError(res, 403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
    return false;
  }
  return true;
}

function requireDeletePerm(user, res, resource, recordCreatedBy) {
  if (!canDeleteRecord(user, resource, recordCreatedBy)) {
    sendError(res, 403, 'Apenas quem lançou este registro ou o Administrador Geral pode excluí-lo.');
    return false;
  }
  return true;
}

function parseId(segment) {
  const n = Number(segment);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function handleApiRequest(db, req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method.toUpperCase();

  // Healthcheck
  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { status: 'ok', service: 'Portal IECVK 2027' });
  }

  // ==================== AUTH ====================
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await parseJsonBody(req);
    const email = cleanStr(body.email, 160).toLowerCase();
    const password = String(body.password ?? '');

    if (!email || !password) {
      return sendError(res, 400, 'Informe e-mail e senha.');
    }

    const row = db
      .prepare('SELECT id, name, email, password_hash, role, active FROM users WHERE lower(email) = ?')
      .get(email);

    if (!row || !verifyPassword(password, row.password_hash)) {
      return sendError(res, 401, 'E-mail ou senha incorretos.');
    }
    if (!row.active) {
      return sendError(res, 403, 'Esta conta está desativada. Procure a secretaria ou o pastor.');
    }

    cleanupExpiredSessions(db);
    const session = createSession(db, row.id);
    const cookie = buildSessionCookie(session.token, session.maxAgeSeconds, req);
    const user = getAuthenticatedUser(db, { headers: { cookie: `iecvk_session=${session.token}` } });
    const { token: _t, ...safeUser } = user;

    return sendJson(res, 200, { user: safeUser, roles: ROLE_META }, { 'Set-Cookie': cookie });
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await parseJsonBody(req);
    const name = cleanStr(body.name, 140);
    const email = cleanStr(body.email, 160).toLowerCase();
    const password = String(body.password ?? '');

    if (!name || !email.includes('@') || password.length < 6) {
      return sendError(res, 400, 'Informe nome completo, e-mail válido e senha com pelo menos 6 caracteres.');
    }

    const dup = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
    if (dup) {
      return sendError(res, 409, 'Já existe uma conta cadastrada com este e-mail.');
    }

    // Contas pessoais criadas pelo autoatendimento recebem perfil padrão de Liderança (sem privilégios de admin)
    const info = db
      .prepare('INSERT INTO users (name, email, password_hash, role, active) VALUES (?, ?, ?, ?, 1)')
      .run(name, email, hashPassword(password), 'lideranca');

    const newUserId = Number(info.lastInsertRowid);
    cleanupExpiredSessions(db);
    const session = createSession(db, newUserId);
    const cookie = buildSessionCookie(session.token, session.maxAgeSeconds, req);
    const createdUser = getAuthenticatedUser(db, { headers: { cookie: `iecvk_session=${session.token}` } });
    const { token: _t, ...safeUser } = createdUser;

    return sendJson(res, 201, { user: safeUser, roles: ROLE_META }, { 'Set-Cookie': cookie });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const user = getAuthenticatedUser(db, req);
    if (user?.token) deleteSession(db, user.token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getAuthenticatedUser(db, req);
    if (!user) return sendJson(res, 200, { authenticated: false, user: null });
    const { token: _t, ...safeUser } = user;
    return sendJson(res, 200, {
      authenticated: true,
      user: safeUser,
      roles: ROLE_META,
      options: ALLOWED_VALUES
    });
  }

  // Todas as rotas abaixo exigem autenticação
  const user = requireAuth(db, req, res);
  if (!user) return;

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const body = await parseJsonBody(req);
    const currentPassword = String(body.currentPassword ?? '');
    const newPassword = String(body.newPassword ?? '');
    if (newPassword.length < 6) {
      return sendError(res, 400, 'A nova senha deve ter pelo menos 6 caracteres.');
    }
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return sendError(res, 400, 'Senha atual incorreta.');
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    return sendJson(res, 200, { ok: true, message: 'Senha alterada com sucesso.' });
  }

  // ==================== PRIVATE FILES ====================
  const fileMatch = pathname.match(/^\/api\/files\/([a-zA-Z0-9-]+)$/);
  if (fileMatch && method === 'GET') {
    const file = getPrivateFile(db, fileMatch[1]);
    if (!file) return sendError(res, 404, 'Arquivo não encontrado.');

    const download = searchParams.get('download') === '1';
    const disposition = download ? 'attachment' : 'inline';
    const content = fs.readFileSync(file.fullPath);

    res.writeHead(200, {
      'Content-Type': file.mime_type,
      'Content-Length': content.length,
      'Content-Disposition': `${disposition}; filename="${file.original_name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(content);
    return;
  }

  // ==================== DASHBOARD ====================
  if (pathname === '/api/dashboard' && method === 'GET') {
    const events = db
      .prepare(
        `SELECT e.id, e.title, e.event_date, e.event_time, e.location, e.created_by, u.name AS created_by_name
         FROM agenda_events e
         LEFT JOIN users u ON u.id = e.created_by
         ORDER BY e.event_date ASC, e.event_time ASC`
      )
      .all();
    const recentMinutes = db
      .prepare(
        `SELECT m.id, m.title, m.meeting_date, m.meeting_type, m.agenda, m.file_id, m.created_by, f.original_name AS file_name
         FROM minutes m
         LEFT JOIN files f ON f.id = m.file_id
         ORDER BY m.meeting_date DESC, m.id DESC
         LIMIT 2`
      )
      .all();
    const allNotices = db
      .prepare(
        'SELECT id, subject, notice_date, audience, message, author_label, created_by FROM notices ORDER BY notice_date DESC, id DESC'
      )
      .all()
      .filter((n) => canViewNotice(user.role, n.audience));

    return sendJson(res, 200, {
      events,
      recentMinutes,
      latestNotice: allNotices[0] || null,
      counts: {
        events: events.length,
        notices: allNotices.length,
        minutes: db.prepare('SELECT COUNT(*) AS c FROM minutes').get().c,
        artPending: db.prepare("SELECT COUNT(*) AS c FROM art_requests WHERE status != 'Entregue'").get().c
      }
    });
  }

  // ==================== AGENDA ====================
  if (pathname === '/api/agenda') {
    if (method === 'GET') {
      if (!requirePerm(user, res, 'agenda', 'read')) return;
      const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
      const month = cleanStr(searchParams.get('month'), 7); // YYYY-MM
      const day = cleanStr(searchParams.get('day'), 10); // YYYY-MM-DD

      let rows = db
        .prepare(
          `SELECT e.id, e.title, e.event_date, e.event_time, e.location, e.created_by, e.created_at, u.name AS created_by_name
           FROM agenda_events e
           LEFT JOIN users u ON u.id = e.created_by
           ORDER BY e.event_date ASC, e.event_time ASC`
        )
        .all();

      if (day) rows = rows.filter((r) => r.event_date === day);
      else if (month) rows = rows.filter((r) => r.event_date.startsWith(month));
      if (q) {
        rows = rows.filter((r) => `${r.title} ${r.event_date} ${r.event_time} ${r.location}`.toLowerCase().includes(q));
      }
      return sendJson(res, 200, { items: rows });
    }
    if (method === 'POST') {
      if (!requirePerm(user, res, 'agenda', 'create')) return;
      const body = await parseJsonBody(req);
      const title = cleanStr(body.title, 160);
      const eventDate = cleanStr(body.event_date, 10);
      const eventTime = cleanStr(body.event_time, 5);
      const location = cleanStr(body.location, 120);

      if (!title || !isIsoDate(eventDate) || !isTime(eventTime) || !location) {
        return sendError(res, 400, 'Preencha corretamente evento, data, hora e local.');
      }
      const info = db
        .prepare('INSERT INTO agenda_events (title, event_date, event_time, location, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(title, eventDate, eventTime, location, user.id);
      const item = db.prepare('SELECT * FROM agenda_events WHERE id = ?').get(info.lastInsertRowid);
      return sendJson(res, 201, { item });
    }
  }

  const agendaIdMatch = pathname.match(/^\/api\/agenda\/(\d+)$/);
  if (agendaIdMatch) {
    const id = parseId(agendaIdMatch[1]);
    if (!id) return sendError(res, 400, 'ID inválido.');
    if (method === 'PUT') {
      const existing = db.prepare('SELECT id, created_by FROM agenda_events WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Evento não encontrado.');
      if (!requireModifyPerm(user, res, 'agenda', existing.created_by)) return;
      const body = await parseJsonBody(req);
      const title = cleanStr(body.title, 160);
      const eventDate = cleanStr(body.event_date, 10);
      const eventTime = cleanStr(body.event_time, 5);
      const location = cleanStr(body.location, 120);
      if (!title || !isIsoDate(eventDate) || !isTime(eventTime) || !location) {
        return sendError(res, 400, 'Preencha corretamente evento, data, hora e local.');
      }
      db.prepare(
        "UPDATE agenda_events SET title = ?, event_date = ?, event_time = ?, location = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(title, eventDate, eventTime, location, id);
      const item = db.prepare('SELECT * FROM agenda_events WHERE id = ?').get(id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      const existing = db.prepare('SELECT id, created_by FROM agenda_events WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Evento não encontrado.');
      if (!requireDeletePerm(user, res, 'agenda', existing.created_by)) return;
      db.prepare('DELETE FROM agenda_events WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== PEDIDOS DE ARTE ====================
  if (pathname === '/api/art-requests') {
    if (method === 'GET') {
      if (!requirePerm(user, res, 'art_requests', 'read')) return;
      const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
      const status = cleanStr(searchParams.get('status'), 40);
      let rows = db
        .prepare(
          `SELECT a.*, u.name AS created_by_name
           FROM art_requests a
           LEFT JOIN users u ON u.id = a.created_by
           ORDER BY a.deadline ASC, a.id DESC`
        )
        .all();
      if (status) rows = rows.filter((r) => r.status === status);
      if (q) {
        rows = rows.filter((r) =>
          `${r.title} ${r.ministry} ${r.format} ${r.assignee} ${r.status} ${r.briefing}`.toLowerCase().includes(q)
        );
      }
      return sendJson(res, 200, { items: rows });
    }
    if (method === 'POST') {
      if (!requirePerm(user, res, 'art_requests', 'create')) return;
      const body = await parseJsonBody(req);
      const title = cleanStr(body.title, 160);
      const deadline = cleanStr(body.deadline, 10);
      const ministry = cleanStr(body.ministry, 100);
      const format = cleanStr(body.format, 40);
      const assignee = cleanStr(body.assignee, 100) || 'Comunicação';
      const status = ALLOWED_VALUES.artStatuses.includes(body.status) ? body.status : 'Recebido';
      const briefing = cleanStr(body.briefing, 2000);

      if (!title || !isIsoDate(deadline) || !ministry || !ALLOWED_VALUES.artFormats.includes(format) || !briefing) {
        return sendError(res, 400, 'Preencha todos os campos obrigatórios do pedido de arte.');
      }
      const info = db
        .prepare(
          'INSERT INTO art_requests (title, deadline, ministry, format, assignee, status, briefing, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(title, deadline, ministry, format, assignee, status, briefing, user.id);
      const item = db.prepare('SELECT * FROM art_requests WHERE id = ?').get(info.lastInsertRowid);
      return sendJson(res, 201, { item });
    }
  }

  const artIdMatch = pathname.match(/^\/api\/art-requests\/(\d+)$/);
  if (artIdMatch) {
    const id = parseId(artIdMatch[1]);
    if (!id) return sendError(res, 400, 'ID inválido.');
    if (method === 'PUT') {
      const existing = db.prepare('SELECT id, created_by FROM art_requests WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Pedido de arte não encontrado.');
      if (!requireModifyPerm(user, res, 'art_requests', existing.created_by)) return;
      const body = await parseJsonBody(req);
      const title = cleanStr(body.title, 160);
      const deadline = cleanStr(body.deadline, 10);
      const ministry = cleanStr(body.ministry, 100);
      const format = cleanStr(body.format, 40);
      const assignee = cleanStr(body.assignee, 100);
      const status = cleanStr(body.status, 40);
      const briefing = cleanStr(body.briefing, 2000);
      if (
        !title ||
        !isIsoDate(deadline) ||
        !ministry ||
        !ALLOWED_VALUES.artFormats.includes(format) ||
        !assignee ||
        !ALLOWED_VALUES.artStatuses.includes(status) ||
        !briefing
      ) {
        return sendError(res, 400, 'Dados inválidos para o pedido de arte.');
      }
      db.prepare(
        `UPDATE art_requests
         SET title = ?, deadline = ?, ministry = ?, format = ?, assignee = ?, status = ?, briefing = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(title, deadline, ministry, format, assignee, status, briefing, id);
      const item = db.prepare('SELECT * FROM art_requests WHERE id = ?').get(id);
      return sendJson(res, 200, { item });
    }
    if (method === 'PATCH') {
      const existing = db.prepare('SELECT id, created_by FROM art_requests WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Pedido de arte não encontrado.');
      if (!requireModifyPerm(user, res, 'art_requests', existing.created_by)) return;
      const body = await parseJsonBody(req);
      if (!ALLOWED_VALUES.artStatuses.includes(body.status)) {
        return sendError(res, 400, 'Situação inválida.');
      }
      db.prepare("UPDATE art_requests SET status = ?, updated_at = datetime('now') WHERE id = ?").run(body.status, id);
      const item = db.prepare('SELECT * FROM art_requests WHERE id = ?').get(id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      const existing = db.prepare('SELECT id, created_by FROM art_requests WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Pedido de arte não encontrado.');
      if (!requireDeletePerm(user, res, 'art_requests', existing.created_by)) return;
      db.prepare('DELETE FROM art_requests WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== PLANEJAMENTO SEMESTRAL ====================
  if (pathname === '/api/plans') {
    if (method === 'GET') {
      if (!requirePerm(user, res, 'plans', 'read')) return;
      const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
      const period = cleanStr(searchParams.get('period'), 30);
      let rows = db
        .prepare(
          `SELECT p.*, u.name AS created_by_name
           FROM semester_plans p
           LEFT JOIN users u ON u.id = p.created_by
           ORDER BY p.period ASC, p.id DESC`
        )
        .all();
      if (period) rows = rows.filter((r) => r.period === period);
      if (q) {
        rows = rows.filter((r) => `${r.project} ${r.period} ${r.team} ${r.objective}`.toLowerCase().includes(q));
      }
      return sendJson(res, 200, { items: rows });
    }
    if (method === 'POST') {
      if (!requirePerm(user, res, 'plans', 'create')) return;
      const body = await parseJsonBody(req);
      const project = cleanStr(body.project, 160);
      const period = cleanStr(body.period, 40);
      const team = cleanStr(body.team, 100);
      const objective = cleanStr(body.objective, 2000);
      if (!project || !ALLOWED_VALUES.planPeriods.includes(period) || !team || !objective) {
        return sendError(res, 400, 'Preencha projeto, período, equipe e objetivo.');
      }
      const info = db
        .prepare('INSERT INTO semester_plans (project, period, team, objective, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(project, period, team, objective, user.id);
      const item = db.prepare('SELECT * FROM semester_plans WHERE id = ?').get(info.lastInsertRowid);
      return sendJson(res, 201, { item });
    }
  }

  const planIdMatch = pathname.match(/^\/api\/plans\/(\d+)$/);
  if (planIdMatch) {
    const id = parseId(planIdMatch[1]);
    if (!id) return sendError(res, 400, 'ID inválido.');
    if (method === 'PUT') {
      const existing = db.prepare('SELECT id, created_by FROM semester_plans WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Planejamento não encontrado.');
      if (!requireModifyPerm(user, res, 'plans', existing.created_by)) return;
      const body = await parseJsonBody(req);
      const project = cleanStr(body.project, 160);
      const period = cleanStr(body.period, 40);
      const team = cleanStr(body.team, 100);
      const objective = cleanStr(body.objective, 2000);
      if (!project || !ALLOWED_VALUES.planPeriods.includes(period) || !team || !objective) {
        return sendError(res, 400, 'Dados inválidos para o planejamento.');
      }
      db.prepare(
        "UPDATE semester_plans SET project = ?, period = ?, team = ?, objective = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(project, period, team, objective, id);
      const item = db.prepare('SELECT * FROM semester_plans WHERE id = ?').get(id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      const existing = db.prepare('SELECT id, created_by FROM semester_plans WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Planejamento não encontrado.');
      if (!requireDeletePerm(user, res, 'plans', existing.created_by)) return;
      db.prepare('DELETE FROM semester_plans WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== ESCALAS ====================
  if (pathname === '/api/schedules') {
    if (method === 'GET') {
      if (!requirePerm(user, res, 'schedules', 'read')) return;
      const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
      let rows = db
        .prepare(
          `SELECT s.*, u.name AS created_by_name
           FROM schedules s
           LEFT JOIN users u ON u.id = s.created_by
           ORDER BY s.schedule_date ASC, s.schedule_time ASC, s.id DESC`
        )
        .all();
      if (q) {
        rows = rows.filter((r) => `${r.team} ${r.schedule_date} ${r.schedule_time} ${r.members}`.toLowerCase().includes(q));
      }
      return sendJson(res, 200, { items: rows });
    }
    if (method === 'POST') {
      if (!requirePerm(user, res, 'schedules', 'create')) return;
      const body = await parseJsonBody(req);
      const team = cleanStr(body.team, 120);
      const scheduleDate = cleanStr(body.schedule_date, 10);
      const scheduleTime = cleanStr(body.schedule_time, 5);
      const members = cleanStr(body.members, 500);
      if (!team || !isIsoDate(scheduleDate) || !isTime(scheduleTime) || !members) {
        return sendError(res, 400, 'Preencha equipe, data, hora e escalados.');
      }
      const info = db
        .prepare('INSERT INTO schedules (team, schedule_date, schedule_time, members, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(team, scheduleDate, scheduleTime, members, user.id);
      const item = db.prepare('SELECT * FROM schedules WHERE id = ?').get(info.lastInsertRowid);
      return sendJson(res, 201, { item });
    }
  }

  const scheduleIdMatch = pathname.match(/^\/api\/schedules\/(\d+)$/);
  if (scheduleIdMatch) {
    const id = parseId(scheduleIdMatch[1]);
    if (!id) return sendError(res, 400, 'ID inválido.');
    if (method === 'PUT') {
      const existing = db.prepare('SELECT id, created_by FROM schedules WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Escala não encontrada.');
      if (!requireModifyPerm(user, res, 'schedules', existing.created_by)) return;
      const body = await parseJsonBody(req);
      const team = cleanStr(body.team, 120);
      const scheduleDate = cleanStr(body.schedule_date, 10);
      const scheduleTime = cleanStr(body.schedule_time, 5);
      const members = cleanStr(body.members, 500);
      if (!team || !isIsoDate(scheduleDate) || !isTime(scheduleTime) || !members) {
        return sendError(res, 400, 'Dados inválidos para a escala.');
      }
      db.prepare(
        "UPDATE schedules SET team = ?, schedule_date = ?, schedule_time = ?, members = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(team, scheduleDate, scheduleTime, members, id);
      const item = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      const existing = db.prepare('SELECT id, created_by FROM schedules WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Escala não encontrada.');
      if (!requireDeletePerm(user, res, 'schedules', existing.created_by)) return;
      db.prepare('DELETE FROM schedules WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== ATAS DE REUNIÕES (com upload PDF privado) ====================
  if (pathname === '/api/minutes') {
    if (method === 'GET') {
      if (!requirePerm(user, res, 'minutes', 'read')) return;
      const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
      const year = cleanStr(searchParams.get('year'), 4);
      const yearsRows = db.prepare('SELECT DISTINCT substr(meeting_date, 1, 4) AS y FROM minutes ORDER BY y DESC').all();
      const years = [...new Set(['2028', '2027', '2026', ...yearsRows.map((r) => r.y)])].sort().reverse();

      let rows = db
        .prepare(
          `SELECT m.id, m.title, m.meeting_date, m.meeting_type, m.agenda, m.file_id, m.created_by, u.name AS created_by_name, f.original_name AS file_name, f.size_bytes
           FROM minutes m
           LEFT JOIN files f ON f.id = m.file_id
           LEFT JOIN users u ON u.id = m.created_by
           ORDER BY m.meeting_date DESC, m.id DESC`
        )
        .all();

      if (year && year !== 'all') rows = rows.filter((r) => r.meeting_date.startsWith(year));
      if (q) {
        rows = rows.filter((r) => `${r.title} ${r.meeting_date} ${r.meeting_type} ${r.agenda}`.toLowerCase().includes(q));
      }
      return sendJson(res, 200, { items: rows, years });
    }
    if (method === 'POST') {
      if (!requirePerm(user, res, 'minutes', 'create')) return;
      const isMultipart = (req.headers['content-type'] || '').includes('multipart/form-data');
      const { fields, files } = isMultipart ? await parseMultipartForm(req) : { fields: await parseJsonBody(req), files: {} };

      const title = cleanStr(fields.title, 180);
      const meetingDate = cleanStr(fields.meeting_date, 10);
      const meetingType = cleanStr(fields.meeting_type, 40);
      const agenda = cleanStr(fields.agenda, 1500);

      if (!title || !isIsoDate(meetingDate) || !ALLOWED_VALUES.minuteTypes.includes(meetingType) || !agenda) {
        return sendError(res, 400, 'Preencha número/título, data, tipo e pauta da ata.');
      }

      let fileId = null;
      if (files.pdf) {
        const saved = savePrivateFile(db, {
          buffer: files.pdf.buffer,
          originalName: files.pdf.originalName,
          category: 'minutes_pdf',
          uploadedBy: user.id
        });
        fileId = saved.id;
      }

      const info = db
        .prepare(
          'INSERT INTO minutes (title, meeting_date, meeting_type, agenda, file_id, created_by) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(title, meetingDate, meetingType, agenda, fileId, user.id);

      const item = db
        .prepare(
          `SELECT m.*, f.original_name AS file_name, f.size_bytes
           FROM minutes m LEFT JOIN files f ON f.id = m.file_id WHERE m.id = ?`
        )
        .get(info.lastInsertRowid);
      return sendJson(res, 201, { item });
    }
  }

  const minuteIdMatch = pathname.match(/^\/api\/minutes\/(\d+)$/);
  if (minuteIdMatch) {
    const id = parseId(minuteIdMatch[1]);
    if (!id) return sendError(res, 400, 'ID inválido.');
    const existing = db.prepare('SELECT * FROM minutes WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Ata não encontrada.');

    if (method === 'PUT') {
      if (!requireModifyPerm(user, res, 'minutes', existing.created_by)) return;
      const isMultipart = (req.headers['content-type'] || '').includes('multipart/form-data');
      const { fields, files } = isMultipart ? await parseMultipartForm(req) : { fields: await parseJsonBody(req), files: {} };

      const title = cleanStr(fields.title, 180);
      const meetingDate = cleanStr(fields.meeting_date, 10);
      const meetingType = cleanStr(fields.meeting_type, 40);
      const agenda = cleanStr(fields.agenda, 1500);

      if (!title || !isIsoDate(meetingDate) || !ALLOWED_VALUES.minuteTypes.includes(meetingType) || !agenda) {
        return sendError(res, 400, 'Dados inválidos para a ata.');
      }

      let fileId = existing.file_id;
      if (files.pdf) {
        const saved = savePrivateFile(db, {
          buffer: files.pdf.buffer,
          originalName: files.pdf.originalName,
          category: 'minutes_pdf',
          uploadedBy: user.id
        });
        if (existing.file_id) deletePrivateFile(db, existing.file_id);
        fileId = saved.id;
      }

      db.prepare(
        `UPDATE minutes
         SET title = ?, meeting_date = ?, meeting_type = ?, agenda = ?, file_id = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(title, meetingDate, meetingType, agenda, fileId, id);

      const item = db
        .prepare(
          `SELECT m.*, f.original_name AS file_name, f.size_bytes
           FROM minutes m LEFT JOIN files f ON f.id = m.file_id WHERE m.id = ?`
        )
        .get(id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      if (!requireDeletePerm(user, res, 'minutes', existing.created_by)) return;
      db.prepare('DELETE FROM minutes WHERE id = ?').run(id);
      if (existing.file_id) deletePrivateFile(db, existing.file_id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== DIRETORIA DA IGREJA (com upload foto privada) ====================
  if (pathname === '/api/directory') {
    if (method === 'GET') {
      if (!requirePerm(user, res, 'directory', 'read')) return;
      const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
      const year = cleanStr(searchParams.get('year'), 4);
      const group = cleanStr(searchParams.get('group'), 40);

      const yearsRows = db.prepare('SELECT DISTINCT year AS y FROM directory_members ORDER BY y DESC').all();
      const years = [...new Set(['2028', '2027', '2026', ...yearsRows.map((r) => r.y)])].sort().reverse();

      let rows = db
        .prepare(
          `SELECT d.id, d.name, d.year, d.group_name, d.role_title, d.photo_file_id, d.created_by, u.name AS created_by_name
           FROM directory_members d
           LEFT JOIN users u ON u.id = d.created_by
           ORDER BY d.id ASC`
        )
        .all();

      if (year && year !== 'all') rows = rows.filter((r) => r.year === year);
      if (group) rows = rows.filter((r) => r.group_name === group);
      if (q) {
        rows = rows.filter((r) => `${r.name} ${r.role_title} ${r.group_name} ${r.year}`.toLowerCase().includes(q));
      }
      return sendJson(res, 200, { items: rows, years });
    }
    if (method === 'POST') {
      if (!requirePerm(user, res, 'directory', 'create')) return;
      const isMultipart = (req.headers['content-type'] || '').includes('multipart/form-data');
      const { fields, files } = isMultipart ? await parseMultipartForm(req) : { fields: await parseJsonBody(req), files: {} };

      const name = cleanStr(fields.name, 140);
      const year = cleanStr(fields.year, 4);
      const groupName = cleanStr(fields.group_name, 40);
      const roleTitle = cleanStr(fields.role_title, 120);

      if (!name || !/^\d{4}$/.test(year) || !ALLOWED_VALUES.directoryGroups.includes(groupName) || !roleTitle) {
        return sendError(res, 400, 'Preencha nome, ano (4 dígitos), grupo e cargo/função.');
      }

      let photoFileId = null;
      if (files.photo) {
        const saved = savePrivateFile(db, {
          buffer: files.photo.buffer,
          originalName: files.photo.originalName,
          category: 'directory_photo',
          uploadedBy: user.id
        });
        photoFileId = saved.id;
      }

      const info = db
        .prepare(
          'INSERT INTO directory_members (name, year, group_name, role_title, photo_file_id, created_by) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(name, year, groupName, roleTitle, photoFileId, user.id);

      const item = db.prepare('SELECT * FROM directory_members WHERE id = ?').get(info.lastInsertRowid);
      return sendJson(res, 201, { item });
    }
  }

  const dirIdMatch = pathname.match(/^\/api\/directory\/(\d+)$/);
  if (dirIdMatch) {
    const id = parseId(dirIdMatch[1]);
    if (!id) return sendError(res, 400, 'ID inválido.');
    const existing = db.prepare('SELECT * FROM directory_members WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Registro não encontrado.');

    if (method === 'PUT') {
      if (!requireModifyPerm(user, res, 'directory', existing.created_by)) return;
      const isMultipart = (req.headers['content-type'] || '').includes('multipart/form-data');
      const { fields, files } = isMultipart ? await parseMultipartForm(req) : { fields: await parseJsonBody(req), files: {} };

      const name = cleanStr(fields.name, 140);
      const year = cleanStr(fields.year, 4);
      const groupName = cleanStr(fields.group_name, 40);
      const roleTitle = cleanStr(fields.role_title, 120);
      const removePhoto = fields.remove_photo === 'true' || fields.remove_photo === true;

      if (!name || !/^\d{4}$/.test(year) || !ALLOWED_VALUES.directoryGroups.includes(groupName) || !roleTitle) {
        return sendError(res, 400, 'Dados inválidos para o membro da diretoria.');
      }

      let photoFileId = existing.photo_file_id;
      if (files.photo) {
        const saved = savePrivateFile(db, {
          buffer: files.photo.buffer,
          originalName: files.photo.originalName,
          category: 'directory_photo',
          uploadedBy: user.id
        });
        if (existing.photo_file_id) deletePrivateFile(db, existing.photo_file_id);
        photoFileId = saved.id;
      } else if (removePhoto && existing.photo_file_id) {
        deletePrivateFile(db, existing.photo_file_id);
        photoFileId = null;
      }

      db.prepare(
        `UPDATE directory_members
         SET name = ?, year = ?, group_name = ?, role_title = ?, photo_file_id = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(name, year, groupName, roleTitle, photoFileId, id);

      const item = db.prepare('SELECT * FROM directory_members WHERE id = ?').get(id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      if (!requireDeletePerm(user, res, 'directory', existing.created_by)) return;
      db.prepare('DELETE FROM directory_members WHERE id = ?').run(id);
      if (existing.photo_file_id) deletePrivateFile(db, existing.photo_file_id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== COMUNICADOS ====================
  if (pathname === '/api/notices') {
    if (method === 'GET') {
      if (!requirePerm(user, res, 'notices', 'read')) return;
      const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
      let rows = db
        .prepare(
          `SELECT n.*, u.name AS created_by_name
           FROM notices n
           LEFT JOIN users u ON u.id = n.created_by
           ORDER BY n.notice_date DESC, n.id DESC`
        )
        .all()
        .filter((n) => canViewNotice(user.role, n.audience));
      if (q) {
        rows = rows.filter((r) => `${r.subject} ${r.notice_date} ${r.audience} ${r.message} ${r.author_label}`.toLowerCase().includes(q));
      }
      return sendJson(res, 200, { items: rows });
    }
    if (method === 'POST') {
      if (!requirePerm(user, res, 'notices', 'create')) return;
      const body = await parseJsonBody(req);
      const subject = cleanStr(body.subject, 180);
      const noticeDate = cleanStr(body.notice_date, 10);
      const audience = cleanStr(body.audience, 60);
      const message = cleanStr(body.message, 4000);
      const authorLabel = user.role === 'pastor' ? 'Pastor' : user.roleShortLabel;

      if (!subject || !isIsoDate(noticeDate) || !ALLOWED_VALUES.noticeAudiences.includes(audience) || !message) {
        return sendError(res, 400, 'Preencha assunto, data, destinatários e mensagem do comunicado.');
      }
      const info = db
        .prepare(
          'INSERT INTO notices (subject, notice_date, audience, message, author_label, created_by) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(subject, noticeDate, audience, message, authorLabel, user.id);
      const item = db.prepare('SELECT * FROM notices WHERE id = ?').get(info.lastInsertRowid);
      return sendJson(res, 201, { item });
    }
  }

  const noticeIdMatch = pathname.match(/^\/api\/notices\/(\d+)$/);
  if (noticeIdMatch) {
    const id = parseId(noticeIdMatch[1]);
    if (!id) return sendError(res, 400, 'ID inválido.');
    if (method === 'PUT') {
      const existing = db.prepare('SELECT id, created_by FROM notices WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Comunicado não encontrado.');
      if (!requireModifyPerm(user, res, 'notices', existing.created_by)) return;
      const body = await parseJsonBody(req);
      const subject = cleanStr(body.subject, 180);
      const noticeDate = cleanStr(body.notice_date, 10);
      const audience = cleanStr(body.audience, 60);
      const message = cleanStr(body.message, 4000);
      if (!subject || !isIsoDate(noticeDate) || !ALLOWED_VALUES.noticeAudiences.includes(audience) || !message) {
        return sendError(res, 400, 'Dados inválidos para o comunicado.');
      }
      db.prepare(
        `UPDATE notices
         SET subject = ?, notice_date = ?, audience = ?, message = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(subject, noticeDate, audience, message, id);
      const item = db.prepare('SELECT * FROM notices WHERE id = ?').get(id);
      return sendJson(res, 200, { item });
    }
    if (method === 'DELETE') {
      const existing = db.prepare('SELECT id, created_by FROM notices WHERE id = ?').get(id);
      if (!existing) return sendError(res, 404, 'Comunicado não encontrado.');
      if (!requireDeletePerm(user, res, 'notices', existing.created_by)) return;
      db.prepare('DELETE FROM notices WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // ==================== GESTÃO DE USUÁRIOS (Pastor/Admin) ====================
  if (pathname === '/api/users') {
    if (method === 'GET') {
      if (!requirePerm(user, res, 'users', 'read')) return;
      const rows = db
        .prepare('SELECT id, name, email, role, active, created_at FROM users ORDER BY id ASC')
        .all()
        .map((u) => ({
          ...u,
          active: Boolean(u.active),
          roleLabel: ROLE_META[u.role]?.label || u.role
        }));
      return sendJson(res, 200, { items: rows });
    }
    if (method === 'POST') {
      if (!requirePerm(user, res, 'users', 'create')) return;
      const body = await parseJsonBody(req);
      const name = cleanStr(body.name, 140);
      const email = cleanStr(body.email, 160).toLowerCase();
      const password = String(body.password ?? '');
      const role = cleanStr(body.role, 30);

      if (!name || !email.includes('@') || password.length < 6 || !ROLES.includes(role)) {
        return sendError(res, 400, 'Informe nome, e-mail válido, senha (mín. 6 caracteres) e perfil.');
      }
      const dup = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
      if (dup) return sendError(res, 409, 'Já existe um usuário cadastrado com este e-mail.');

      const info = db
        .prepare('INSERT INTO users (name, email, password_hash, role, active) VALUES (?, ?, ?, ?, 1)')
        .run(name, email, hashPassword(password), role);
      const created = db
        .prepare('SELECT id, name, email, role, active, created_at FROM users WHERE id = ?')
        .get(info.lastInsertRowid);
      return sendJson(res, 201, {
        item: { ...created, active: Boolean(created.active), roleLabel: ROLE_META[created.role]?.label || created.role }
      });
    }
  }

  const userIdMatch = pathname.match(/^\/api\/users\/(\d+)$/);
  if (userIdMatch) {
    const id = parseId(userIdMatch[1]);
    if (!id) return sendError(res, 400, 'ID inválido.');
    const existing = db.prepare('SELECT id, name, email, role, active FROM users WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Usuário não encontrado.');

    if (method === 'PUT') {
      if (!requirePerm(user, res, 'users', 'update')) return;
      const body = await parseJsonBody(req);
      const name = cleanStr(body.name ?? existing.name, 140);
      const role = cleanStr(body.role ?? existing.role, 30);
      const active = body.active !== undefined ? (body.active ? 1 : 0) : existing.active;
      const newPassword = body.password ? String(body.password) : '';

      if (!name || !ROLES.includes(role)) {
        return sendError(res, 400, 'Nome ou perfil inválido.');
      }
      if (id === user.id && (!active || role !== 'pastor')) {
        return sendError(res, 400, 'Você não pode desativar ou remover o perfil administrador da sua própria conta.');
      }
      if (newPassword && newPassword.length < 6) {
        return sendError(res, 400, 'A nova senha deve ter pelo menos 6 caracteres.');
      }

      if (newPassword) {
        db.prepare('UPDATE users SET name = ?, role = ?, active = ?, password_hash = ? WHERE id = ?').run(
          name,
          role,
          active,
          hashPassword(newPassword),
          id
        );
      } else {
        db.prepare('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?').run(name, role, active, id);
      }

      if (!active) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      }

      const updated = db
        .prepare('SELECT id, name, email, role, active, created_at FROM users WHERE id = ?')
        .get(id);
      return sendJson(res, 200, {
        item: { ...updated, active: Boolean(updated.active), roleLabel: ROLE_META[updated.role]?.label || updated.role }
      });
    }

    if (method === 'DELETE') {
      if (!requirePerm(user, res, 'users', 'delete')) return;
      if (id === user.id) {
        return sendError(res, 400, 'Você não pode excluir sua própria conta.');
      }
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }
  }

  return sendError(res, 404, 'Rota da API não encontrada.');
}
