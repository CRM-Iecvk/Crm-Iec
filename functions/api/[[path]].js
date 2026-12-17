// Cloudflare Pages Function: API completa do Portal IECVK • Gestão 2027
// Runtime: Cloudflare Workers (Web Standard APIs + D1 SQLite + R2 opcional)

const SESSION_COOKIE = 'iecvk_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias
const PBKDF2_ITERATIONS = 100000;
const CHUNK_CHARS = 380000; // < 400 KB por linha no D1 (limite do D1 é 1 MB/linha)
const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const ROLES = ['pastor', 'diretoria', 'lideranca', 'comunicacao'];

const ROLE_META = {
  pastor: {
    label: 'Administrador Geral (Pastor)',
    shortLabel: 'Admin Geral',
    description: 'Acesso total a todas as seções, gestão de contas pessoais e permissão para editar e excluir registros de qualquer conta.'
  },
  diretoria: {
    label: 'Diretoria',
    shortLabel: 'Diretoria',
    description: 'Visualiza todas as informações do portal e lança em todas as seções; edita e exclui apenas seus próprios lançamentos.'
  },
  lideranca: {
    label: 'Liderança / Membro',
    shortLabel: 'Membro',
    description: 'Visualiza todas as informações do portal e lança em agenda, pedidos de arte, planejamento e escalas; edita e exclui apenas seus próprios lançamentos.'
  },
  comunicacao: {
    label: 'Comunicação',
    shortLabel: 'Comunicação',
    description: 'Visualiza todas as informações do portal e lança em pedidos de arte e agenda; edita e exclui apenas seus próprios lançamentos.'
  }
};

const PERMISSIONS = {
  pastor: {
    agenda: { read: true, create: true, update: true, delete: true },
    art_requests: { read: true, create: true, update: true, delete: true },
    plans: { read: true, create: true, update: true, delete: true },
    schedules: { read: true, create: true, update: true, delete: true },
    minutes: { read: true, create: true, update: true, delete: true },
    directory: { read: true, create: true, update: true, delete: true },
    notices: { read: true, create: true, update: true, delete: true },
    users: { read: true, create: true, update: true, delete: true }
  },
  diretoria: {
    agenda: { read: true, create: true, update: false, delete: false },
    art_requests: { read: true, create: true, update: false, delete: false },
    plans: { read: true, create: true, update: false, delete: false },
    schedules: { read: true, create: true, update: false, delete: false },
    minutes: { read: true, create: true, update: false, delete: false },
    directory: { read: true, create: true, update: false, delete: false },
    notices: { read: true, create: true, update: false, delete: false },
    users: { read: false, create: false, update: false, delete: false }
  },
  lideranca: {
    agenda: { read: true, create: true, update: false, delete: false },
    art_requests: { read: true, create: true, update: false, delete: false },
    plans: { read: true, create: true, update: false, delete: false },
    schedules: { read: true, create: true, update: false, delete: false },
    minutes: { read: true, create: false, update: false, delete: false },
    directory: { read: true, create: false, update: false, delete: false },
    notices: { read: true, create: false, update: false, delete: false },
    users: { read: false, create: false, update: false, delete: false }
  },
  comunicacao: {
    agenda: { read: true, create: true, update: false, delete: false },
    art_requests: { read: true, create: true, update: false, delete: false },
    plans: { read: true, create: false, update: false, delete: false },
    schedules: { read: true, create: false, update: false, delete: false },
    minutes: { read: true, create: false, update: false, delete: false },
    directory: { read: true, create: false, update: false, delete: false },
    notices: { read: true, create: false, update: false, delete: false },
    users: { read: false, create: false, update: false, delete: false }
  }
};

const ALLOWED_VALUES = {
  directoryGroups: ['Diretoria', 'Liderança', 'Presbitério'],
  minuteTypes: ['Ordinária', 'Extraordinária'],
  noticeAudiences: ['Liderança e Diretoria Geral', 'Liderança', 'Diretoria Geral'],
  planPeriods: ['1º semestre', '2º semestre'],
  artFormats: ['Feed', 'Stories', 'Telão', 'Impresso'],
  artStatuses: ['Recebido', 'Em produção', 'Entregue']
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// ==================== HELPERS DE RESPOSTA & VALIDAÇÃO ====================

function jsonRes(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders
    }
  });
}

function errRes(status, message) {
  return jsonRes({ error: message }, status);
}

function cleanStr(val, maxLen = 500) {
  return String(val ?? '').trim().slice(0, maxLen);
}

function isIsoDate(val) {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function isTime(val) {
  return /^\d{2}:\d{2}$/.test(val);
}

function parseId(seg) {
  const n = Number(seg);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function hasPermission(role, resource, action) {
  return Boolean(PERMISSIONS[role]?.[resource]?.[action]);
}

function canModifyRecord(user, resource, recordCreatedBy) {
  if (!user) return false;
  if (user.role === 'pastor' && hasPermission(user.role, resource, 'delete')) return true;
  if (recordCreatedBy != null && Number(recordCreatedBy) === Number(user.id)) return true;
  return false;
}

// ==================== WEB CRYPTO (PBKDF2-SHA256 & TOKENS) ====================

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function randomHex(byteLen = 32) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', textEncoder.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2:${PBKDF2_ITERATIONS}:${bytesToHex(salt)}:${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  const key = await crypto.subtle.importKey('raw', textEncoder.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    expected.length * 8
  );
  return constantTimeEqual(expected, new Uint8Array(bits));
}

// ==================== COOKIES & SESSÃO ====================

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function buildSessionCookie(token, maxAgeSeconds, request) {
  const url = new URL(request.url);
  const isHttps =
    url.protocol === 'https:' ||
    String(request.headers.get('x-forwarded-proto') || '').toLowerCase() === 'https';
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secureFlag}`;
}

function buildClearSessionCookie(request) {
  const url = new URL(request.url);
  const isHttps =
    url.protocol === 'https:' ||
    String(request.headers.get('x-forwarded-proto') || '').toLowerCase() === 'https';
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`;
}

async function createSession(db, userId) {
  const token = randomHex(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(token, userId, expiresAt).run();
  return { token, maxAgeSeconds: Math.floor(SESSION_TTL_MS / 1000) };
}

async function getAuthenticatedUser(db, request) {
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const row = await db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.active, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .bind(token)
    .first();

  if (!row) return null;
  if (!row.active || new Date(row.expires_at).getTime() <= Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    roleLabel: ROLE_META[row.role]?.label || row.role,
    roleShortLabel: ROLE_META[row.role]?.shortLabel || row.role,
    active: Boolean(row.active),
    permissions: PERMISSIONS[row.role] || {},
    token
  };
}

// ==================== ARMAZENAMENTO PRIVADO (R2 OU D1 CHUNKED) ====================

function bytesToBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function detectMimeBySignature(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  // PDF: %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return { mime: 'application/pdf', ext: '.pdf' };
  }
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { mime: 'image/png', ext: '.png' };
  }
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // WebP: RIFF....WEBP
  if (
    textDecoder.decode(bytes.subarray(0, 4)) === 'RIFF' &&
    textDecoder.decode(bytes.subarray(8, 12)) === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

function sanitizeFilename(name) {
  const base = String(name || 'arquivo')
    .replace(/^.*[\\/]/, '')
    .replace(/[^\w.\-() ]+/g, '_');
  return base.slice(0, 120) || 'arquivo';
}

async function savePrivateFile(env, { bytes, originalName, category, uploadedBy }) {
  const detected = detectMimeBySignature(bytes);
  if (!detected) {
    const err = new Error('Formato de arquivo inválido ou corrompido.');
    err.statusCode = 400;
    throw err;
  }

  if (category === 'minutes_pdf') {
    if (detected.mime !== 'application/pdf') {
      const err = new Error('Apenas arquivos PDF válidos são permitidos para atas.');
      err.statusCode = 400;
      throw err;
    }
    if (bytes.length > MAX_PDF_BYTES) {
      const err = new Error('O arquivo PDF excede o limite de 10 MB.');
      err.statusCode = 400;
      throw err;
    }
  } else if (category === 'directory_photo') {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(detected.mime)) {
      const err = new Error('Apenas imagens JPG, PNG ou WebP são permitidas para fotos.');
      err.statusCode = 400;
      throw err;
    }
    if (bytes.length > MAX_IMAGE_BYTES) {
      const err = new Error('A imagem excede o limite de 5 MB.');
      err.statusCode = 400;
      throw err;
    }
  } else {
    const err = new Error('Categoria de arquivo inválida.');
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const storageKey = `${id}${detected.ext}`;
  const safeName = sanitizeFilename(originalName || `arquivo${detected.ext}`);
  const useR2 = Boolean(env.BUCKET);

  await env.DB.prepare(
    `INSERT INTO files (id, original_name, mime_type, size_bytes, storage_backend, storage_key, category, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, safeName, detected.mime, bytes.length, useR2 ? 'r2' : 'd1', storageKey, category, uploadedBy || null)
    .run();

  if (useR2) {
    await env.BUCKET.put(storageKey, bytes, { httpMetadata: { contentType: detected.mime } });
  } else {
    const b64 = bytesToBase64(bytes);
    const stmts = [];
    for (let idx = 0, pos = 0; pos < b64.length; idx++, pos += CHUNK_CHARS) {
      stmts.push(
        env.DB.prepare('INSERT INTO file_chunks (file_id, chunk_index, data_base64) VALUES (?, ?, ?)').bind(
          id,
          idx,
          b64.slice(pos, pos + CHUNK_CHARS)
        )
      );
    }
    if (stmts.length) await env.DB.batch(stmts);
  }

  return { id, originalName: safeName, mimeType: detected.mime, sizeBytes: bytes.length };
}

async function readPrivateFile(env, id) {
  const row = await env.DB.prepare(
    'SELECT id, original_name, mime_type, size_bytes, storage_backend, storage_key FROM files WHERE id = ?'
  )
    .bind(id)
    .first();
  if (!row) return null;

  if (row.storage_backend === 'r2' && env.BUCKET) {
    const obj = await env.BUCKET.get(row.storage_key);
    if (!obj) return null;
    const bytes = new Uint8Array(await obj.arrayBuffer());
    return { ...row, bytes };
  }

  const chunks = await env.DB.prepare('SELECT data_base64 FROM file_chunks WHERE file_id = ? ORDER BY chunk_index ASC')
    .bind(id)
    .all();
  if (!chunks.results || !chunks.results.length) return null;
  const fullB64 = chunks.results.map((c) => c.data_base64).join('');
  return { ...row, bytes: base64ToBytes(fullB64) };
}

async function deletePrivateFile(env, id) {
  if (!id) return;
  const row = await env.DB.prepare('SELECT storage_backend, storage_key FROM files WHERE id = ?').bind(id).first();
  if (!row) return;
  if (row.storage_backend === 'r2' && env.BUCKET) {
    try {
      await env.BUCKET.delete(row.storage_key);
    } catch {
      // ignora
    }
  }
  await env.DB.prepare('DELETE FROM file_chunks WHERE file_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM files WHERE id = ?').bind(id).run();
}

function escapePdfText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function buildSampleMinutePdf({ title, date, type, agenda }) {
  const lines = [
    'IGREJA CONGREGACIONAL DE VILA KENNEDY - IECVK',
    'Portal Administrativo - Gestao 2027',
    '----------------------------------------------------------------',
    `Documento: ${title}`,
    `Data: ${date}   |   Tipo: ${type}`,
    '',
    'Pauta / Resumo:',
    ...String(agenda || '')
      .match(/.{1,78}(\s|$)/g)
      .map((l) => l.trim()),
    '',
    '----------------------------------------------------------------',
    'Documento ilustrativo gerado automaticamente pelo Portal IECVK.',
    'Substitua este arquivo anexando o PDF oficial escaneado/assinado.'
  ];

  const streamLines = ['BT', '/F1 12 Tf', '56 770 Td', '18 TL'];
  lines.forEach((line, idx) => {
    const escaped = escapePdfText(line);
    if (idx === 0) {
      streamLines.push('/F1 14 Tf', `(${escaped}) Tj`, 'T*', '/F1 11 Tf');
    } else {
      streamLines.push(`(${escaped}) Tj`, 'T*');
    }
  });
  streamLines.push('ET');
  const stream = streamLines.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${textEncoder.encode(stream).length} >>\nstream\n${stream}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(textEncoder.encode(pdf).length);
    pdf += obj;
  }
  const xrefOffset = textEncoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return textEncoder.encode(pdf);
}

// ==================== AUTO-INICIALIZAÇÃO DO BANCO D1 ====================

const initializedDbs = new WeakSet();

async function ensureDatabaseReady(env) {
  if (initializedDbs.has(env.DB)) return;

  const schemaSql = [
    `CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('pastor', 'diretoria', 'lideranca', 'comunicacao')),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      storage_backend TEXT NOT NULL DEFAULT 'd1',
      storage_key TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('minutes_pdf', 'directory_photo')),
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS file_chunks (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      PRIMARY KEY (file_id, chunk_index)
    )`,
    `CREATE TABLE IF NOT EXISTS agenda_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time TEXT NOT NULL,
      location TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS art_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      deadline TEXT NOT NULL,
      ministry TEXT NOT NULL,
      format TEXT NOT NULL,
      assignee TEXT NOT NULL,
      status TEXT NOT NULL,
      briefing TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS semester_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project TEXT NOT NULL,
      period TEXT NOT NULL,
      team TEXT NOT NULL,
      objective TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team TEXT NOT NULL,
      schedule_date TEXT NOT NULL,
      schedule_time TEXT NOT NULL,
      members TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS minutes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      meeting_date TEXT NOT NULL,
      meeting_type TEXT NOT NULL,
      agenda TEXT NOT NULL,
      file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS directory_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      year TEXT NOT NULL,
      group_name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      photo_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      notice_date TEXT NOT NULL,
      audience TEXT NOT NULL,
      message TEXT NOT NULL,
      author_label TEXT NOT NULL DEFAULT 'Pastor',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    'CREATE INDEX IF NOT EXISTS idx_agenda_date ON agenda_events(event_date, event_time)',
    'CREATE INDEX IF NOT EXISTS idx_minutes_date ON minutes(meeting_date DESC)',
    'CREATE INDEX IF NOT EXISTS idx_directory_year ON directory_members(year, group_name)',
    'CREATE INDEX IF NOT EXISTS idx_notices_date ON notices(notice_date DESC)'
  ];

  await env.DB.batch(schemaSql.map((sql) => env.DB.prepare(sql)));

  const countRow = await env.DB.prepare('SELECT COUNT(*) AS count FROM users').first();
  if (!countRow || Number(countRow.count) === 0) {
    const adminName = env.ADMIN_NAME || 'Pr. Roberto Mendes';
    const adminEmail = (env.ADMIN_EMAIL || 'pastor@iecvk.org.br').toLowerCase();
    const adminPass = env.ADMIN_PASSWORD || 'iecvk2027';

    const adminHash = await hashPassword(adminPass);
    const inserted = await env.DB.prepare(
      'INSERT INTO users (name, email, password_hash, role, active) VALUES (?, ?, ?, ?, 1)'
    )
      .bind(adminName, adminEmail, adminHash, 'pastor')
      .run();
    const adminId = Number(inserted.meta?.last_row_id || 1);

    const seedStmts = [
      // Agenda
      env.DB.prepare('INSERT INTO agenda_events (title, event_date, event_time, location, created_by) VALUES (?, ?, ?, ?, ?)').bind('Escola Bíblica Dominical', '2027-03-07', '10:00', 'Templo', adminId),
      env.DB.prepare('INSERT INTO agenda_events (title, event_date, event_time, location, created_by) VALUES (?, ?, ?, ?, ?)').bind('Culto de domingo', '2027-03-07', '18:00', 'Templo', adminId),
      env.DB.prepare('INSERT INTO agenda_events (title, event_date, event_time, location, created_by) VALUES (?, ?, ?, ?, ?)').bind('Culto de quinta-feira', '2027-03-11', '19:30', 'Templo', adminId),
      env.DB.prepare('INSERT INTO agenda_events (title, event_date, event_time, location, created_by) VALUES (?, ?, ?, ?, ?)').bind('Classe de batismo', '2027-03-14', '10:00', 'Sala 1', adminId),
      // Pedidos de arte
      env.DB.prepare('INSERT INTO art_requests (title, deadline, ministry, format, assignee, status, briefing, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind('Culto de Missões', '2027-03-12', 'Missões', 'Feed', 'Comunicação', 'Em produção', 'Convite para o culto.', adminId),
      env.DB.prepare('INSERT INTO art_requests (title, deadline, ministry, format, assignee, status, briefing, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind('Classe de batismo', '2027-03-08', 'EBD', 'Stories', 'Comunicação', 'Recebido', 'Divulgação das inscrições.', adminId),
      // Planejamento semestral
      env.DB.prepare('INSERT INTO semester_plans (project, period, team, objective, created_by) VALUES (?, ?, ?, ?, ?)').bind('Formação de professores', '1º semestre', 'EBD', 'Organizar um encontro de capacitação.', adminId),
      env.DB.prepare('INSERT INTO semester_plans (project, period, team, objective, created_by) VALUES (?, ?, ?, ?, ?)').bind('Encontro de jovens', '2º semestre', 'Juventude', 'Preparar o retiro.', adminId),
      // Escalas
      env.DB.prepare('INSERT INTO schedules (team, schedule_date, schedule_time, members, created_by) VALUES (?, ?, ?, ?, ?)').bind('Recepção', '2027-03-07', '18:00', 'Ana e Carlos', adminId),
      env.DB.prepare('INSERT INTO schedules (team, schedule_date, schedule_time, members, created_by) VALUES (?, ?, ?, ?, ?)').bind('Louvor', '2027-03-07', '18:00', 'Equipe A', adminId),
      // Diretoria
      env.DB.prepare('INSERT INTO directory_members (name, year, group_name, role_title, created_by) VALUES (?, ?, ?, ?, ?)').bind('Carlos Lima', '2027', 'Diretoria', 'Presidente', adminId),
      env.DB.prepare('INSERT INTO directory_members (name, year, group_name, role_title, created_by) VALUES (?, ?, ?, ?, ?)').bind('Ana Souza', '2027', 'Diretoria', 'Secretária', adminId),
      env.DB.prepare('INSERT INTO directory_members (name, year, group_name, role_title, created_by) VALUES (?, ?, ?, ?, ?)').bind('Marcos Silva', '2027', 'Presbitério', 'Presbítero', adminId),
      env.DB.prepare('INSERT INTO directory_members (name, year, group_name, role_title, created_by) VALUES (?, ?, ?, ?, ?)').bind('Clara Reis', '2027', 'Liderança', 'Escola Bíblica Dominical', adminId),
      env.DB.prepare('INSERT INTO directory_members (name, year, group_name, role_title, created_by) VALUES (?, ?, ?, ?, ?)').bind('Daniel Alves', '2027', 'Liderança', 'Louvor', adminId),
      env.DB.prepare('INSERT INTO directory_members (name, year, group_name, role_title, created_by) VALUES (?, ?, ?, ?, ?)').bind('Lucas Gomes', '2027', 'Presbitério', 'Presbítero', adminId),
      // Comunicados
      env.DB.prepare('INSERT INTO notices (subject, notice_date, audience, message, author_label, created_by) VALUES (?, ?, ?, ?, ?, ?)').bind(
        'Início da classe de batismo',
        '2027-03-05',
        'Liderança e Diretoria Geral',
        'A nova turma começa em 14 de março, às 10h, na sala 1. Peço aos líderes que encaminhem os nomes dos interessados à secretaria até o dia 11.',
        'Pastor',
        adminId
      ),
      env.DB.prepare('INSERT INTO notices (subject, notice_date, audience, message, author_label, created_by) VALUES (?, ?, ?, ?, ?, ?)').bind(
        'Reunião da diretoria',
        '2027-03-01',
        'Diretoria Geral',
        'Vamos revisar a programação do semestre. Enviem as pautas à secretaria até sexta-feira.',
        'Pastor',
        adminId
      )
    ];

    await env.DB.batch(seedStmts);

    // Atas ilustrativas com PDF válido no armazenamento privado
    const sampleMinutes = [
      {
        title: 'Ata 002 • Reunião de membros',
        meeting_date: '2027-02-21',
        meeting_type: 'Ordinária',
        agenda: 'Planejamento do semestre',
        filename: 'Ata_002_Reuniao_de_membros_2027-02-21.pdf'
      },
      {
        title: 'Ata 001 • Reunião de membros',
        meeting_date: '2027-01-17',
        meeting_type: 'Extraordinária',
        agenda: 'Composição das equipes',
        filename: 'Ata_001_Reuniao_de_membros_2027-01-17.pdf'
      }
    ];

    for (const m of sampleMinutes) {
      const pdfBytes = buildSampleMinutePdf({
        title: m.title,
        date: m.meeting_date.split('-').reverse().join('/'),
        type: m.meeting_type,
        agenda: m.agenda
      });
      const saved = await savePrivateFile(env, {
        bytes: pdfBytes,
        originalName: m.filename,
        category: 'minutes_pdf',
        uploadedBy: adminId
      });
      await env.DB.prepare(
        'INSERT INTO minutes (title, meeting_date, meeting_type, agenda, file_id, created_by) VALUES (?, ?, ?, ?, ?, ?)'
      )
        .bind(m.title, m.meeting_date, m.meeting_type, m.agenda, saved.id, adminId)
        .run();
    }
  }

  initializedDbs.add(env.DB);
}

// ==================== PARSERS DE REQUEST ====================

async function parseJson(request) {
  try {
    const text = await request.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch {
    const err = new Error('JSON inválido no corpo da requisição.');
    err.statusCode = 400;
    throw err;
  }
}

async function parseBodyOrForm(request) {
  const ct = request.headers.get('content-type') || '';
  if (ct.includes('multipart/form-data')) {
    const fd = await request.formData();
    const fields = {};
    const files = {};
    for (const [k, v] of fd.entries()) {
      if (v && typeof v === 'object' && typeof v.arrayBuffer === 'function') {
        if (v.size > 0) {
          files[k] = {
            originalName: v.name || 'arquivo',
            mimeType: v.type || 'application/octet-stream',
            bytes: new Uint8Array(await v.arrayBuffer())
          };
        }
      } else {
        fields[k] = String(v);
      }
    }
    return { fields, files };
  }
  return { fields: await parseJson(request), files: {} };
}

// ==================== HANDLER PRINCIPAL ====================

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const { pathname, searchParams } = url;
  const method = request.method.toUpperCase();

  try {
    if (pathname === '/api/health' && method === 'GET') {
      return jsonRes({ status: 'ok', service: 'Portal IECVK 2027 (Cloudflare Pages)', dbBound: Boolean(env.DB) });
    }

    if (!env.DB) {
      return errRes(
        503,
        "Banco de dados D1 (binding 'DB') não configurado no Cloudflare Pages. Vincule um banco D1 chamado 'DB' em Settings → Functions → D1 database bindings."
      );
    }

    await ensureDatabaseReady(env);
    const db = env.DB;

    // ==================== AUTH ====================
    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await parseJson(request);
      const email = cleanStr(body.email, 160).toLowerCase();
      const password = String(body.password ?? '');
      if (!email || !password) return errRes(400, 'Informe e-mail e senha.');

      const row = await db
        .prepare('SELECT id, name, email, password_hash, role, active FROM users WHERE lower(email) = ?')
        .bind(email)
        .first();

      if (!row || !(await verifyPassword(password, row.password_hash))) {
        return errRes(401, 'E-mail ou senha incorretos.');
      }
      if (!row.active) {
        return errRes(403, 'Esta conta está desativada. Procure a secretaria ou o administrador.');
      }

      await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(new Date().toISOString()).run();
      const session = await createSession(db, row.id);
      const cookie = buildSessionCookie(session.token, session.maxAgeSeconds, request);
      const safeUser = {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        roleLabel: ROLE_META[row.role]?.label || row.role,
        roleShortLabel: ROLE_META[row.role]?.shortLabel || row.role,
        active: true,
        permissions: PERMISSIONS[row.role] || {}
      };
      return jsonRes({ user: safeUser, roles: ROLE_META }, 200, { 'Set-Cookie': cookie });
    }

    if (pathname === '/api/auth/register' && method === 'POST') {
      const body = await parseJson(request);
      const name = cleanStr(body.name, 140);
      const email = cleanStr(body.email, 160).toLowerCase();
      const password = String(body.password ?? '');

      if (!name || !email.includes('@') || password.length < 6) {
        return errRes(400, 'Informe nome completo, e-mail válido e senha com pelo menos 6 caracteres.');
      }

      const dup = await db.prepare('SELECT id FROM users WHERE lower(email) = ?').bind(email).first();
      if (dup) return errRes(409, 'Já existe uma conta cadastrada com este e-mail.');

      const passHash = await hashPassword(password);
      const info = await db
        .prepare('INSERT INTO users (name, email, password_hash, role, active) VALUES (?, ?, ?, ?, 1)')
        .bind(name, email, passHash, 'lideranca')
        .run();
      const newUserId = Number(info.meta?.last_row_id);

      await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(new Date().toISOString()).run();
      const session = await createSession(db, newUserId);
      const cookie = buildSessionCookie(session.token, session.maxAgeSeconds, request);
      const safeUser = {
        id: newUserId,
        name,
        email,
        role: 'lideranca',
        roleLabel: ROLE_META.lideranca.label,
        roleShortLabel: ROLE_META.lideranca.shortLabel,
        active: true,
        permissions: PERMISSIONS.lideranca
      };
      return jsonRes({ user: safeUser, roles: ROLE_META }, 201, { 'Set-Cookie': cookie });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const user = await getAuthenticatedUser(db, request);
      if (user?.token) {
        await db.prepare('DELETE FROM sessions WHERE token = ?').bind(user.token).run();
      }
      return jsonRes({ ok: true }, 200, { 'Set-Cookie': buildClearSessionCookie(request) });
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const user = await getAuthenticatedUser(db, request);
      if (!user) return jsonRes({ authenticated: false, user: null });
      const { token: _t, ...safeUser } = user;
      return jsonRes({ authenticated: true, user: safeUser, roles: ROLE_META, options: ALLOWED_VALUES });
    }

    // ==================== ROTAS AUTENTICADAS ====================
    const user = await getAuthenticatedUser(db, request);
    if (!user) {
      return errRes(401, 'Sessão expirada ou não autenticada. Faça login novamente.');
    }

    if (pathname === '/api/auth/change-password' && method === 'POST') {
      const body = await parseJson(request);
      const currentPassword = String(body.currentPassword ?? '');
      const newPassword = String(body.newPassword ?? '');
      if (newPassword.length < 6) return errRes(400, 'A nova senha deve ter pelo menos 6 caracteres.');

      const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first();
      if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
        return errRes(400, 'Senha atual incorreta.');
      }
      await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(newPassword), user.id).run();
      return jsonRes({ ok: true, message: 'Senha alterada com sucesso.' });
    }

    // ==================== ARQUIVOS PRIVADOS ====================
    const fileMatch = pathname.match(/^\/api\/files\/([a-zA-Z0-9-]+)$/);
    if (fileMatch && method === 'GET') {
      const file = await readPrivateFile(env, fileMatch[1]);
      if (!file) return errRes(404, 'Arquivo não encontrado.');
      const download = searchParams.get('download') === '1';
      return new Response(file.bytes, {
        status: 200,
        headers: {
          'Content-Type': file.mime_type,
          'Content-Length': String(file.bytes.length),
          'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${file.original_name}"`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    // ==================== DASHBOARD ====================
    if (pathname === '/api/dashboard' && method === 'GET') {
      const [eventsRes, minutesRes, noticesRes, minutesCount, artPending] = await Promise.all([
        db
          .prepare(
            `SELECT e.id, e.title, e.event_date, e.event_time, e.location, e.created_by, u.name AS created_by_name
             FROM agenda_events e
             LEFT JOIN users u ON u.id = e.created_by
             ORDER BY e.event_date ASC, e.event_time ASC`
          )
          .all(),
        db
          .prepare(
            `SELECT m.id, m.title, m.meeting_date, m.meeting_type, m.agenda, m.file_id, m.created_by, f.original_name AS file_name
             FROM minutes m
             LEFT JOIN files f ON f.id = m.file_id
             ORDER BY m.meeting_date DESC, m.id DESC
             LIMIT 2`
          )
          .all(),
        db
          .prepare('SELECT id, subject, notice_date, audience, message, author_label, created_by FROM notices ORDER BY notice_date DESC, id DESC')
          .all(),
        db.prepare('SELECT COUNT(*) AS c FROM minutes').first(),
        db.prepare("SELECT COUNT(*) AS c FROM art_requests WHERE status != 'Entregue'").first()
      ]);

      const events = eventsRes.results || [];
      const recentMinutes = minutesRes.results || [];
      const allNotices = noticesRes.results || [];

      return jsonRes({
        events,
        recentMinutes,
        latestNotice: allNotices[0] || null,
        counts: {
          events: events.length,
          notices: allNotices.length,
          minutes: Number(minutesCount?.c || 0),
          artPending: Number(artPending?.c || 0)
        }
      });
    }

    // ==================== AGENDA ====================
    if (pathname === '/api/agenda') {
      if (method === 'GET') {
        if (!hasPermission(user.role, 'agenda', 'read')) return errRes(403, 'Sem permissão.');
        const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
        const month = cleanStr(searchParams.get('month'), 7);
        const day = cleanStr(searchParams.get('day'), 10);
        let rows =
          (
            await db
              .prepare(
                `SELECT e.id, e.title, e.event_date, e.event_time, e.location, e.created_by, e.created_at, u.name AS created_by_name
                 FROM agenda_events e
                 LEFT JOIN users u ON u.id = e.created_by
                 ORDER BY e.event_date ASC, e.event_time ASC`
              )
              .all()
          ).results || [];
        if (day) rows = rows.filter((r) => r.event_date === day);
        else if (month) rows = rows.filter((r) => r.event_date.startsWith(month));
        if (q) rows = rows.filter((r) => `${r.title} ${r.event_date} ${r.event_time} ${r.location}`.toLowerCase().includes(q));
        return jsonRes({ items: rows });
      }
      if (method === 'POST') {
        if (!hasPermission(user.role, 'agenda', 'create')) return errRes(403, 'Sem permissão para criar eventos.');
        const body = await parseJson(request);
        const title = cleanStr(body.title, 160);
        const eventDate = cleanStr(body.event_date, 10);
        const eventTime = cleanStr(body.event_time, 5);
        const location = cleanStr(body.location, 120);
        if (!title || !isIsoDate(eventDate) || !isTime(eventTime) || !location) {
          return errRes(400, 'Preencha corretamente evento, data, hora e local.');
        }
        const info = await db
          .prepare('INSERT INTO agenda_events (title, event_date, event_time, location, created_by) VALUES (?, ?, ?, ?, ?)')
          .bind(title, eventDate, eventTime, location, user.id)
          .run();
        const item = await db.prepare('SELECT * FROM agenda_events WHERE id = ?').bind(info.meta?.last_row_id).first();
        return jsonRes({ item }, 201);
      }
    }

    const agendaIdMatch = pathname.match(/^\/api\/agenda\/(\d+)$/);
    if (agendaIdMatch) {
      const id = parseId(agendaIdMatch[1]);
      if (!id) return errRes(400, 'ID inválido.');
      const existing = await db.prepare('SELECT id, created_by FROM agenda_events WHERE id = ?').bind(id).first();
      if (!existing) return errRes(404, 'Evento não encontrado.');

      if (method === 'PUT') {
        if (!canModifyRecord(user, 'agenda', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
        }
        const body = await parseJson(request);
        const title = cleanStr(body.title, 160);
        const eventDate = cleanStr(body.event_date, 10);
        const eventTime = cleanStr(body.event_time, 5);
        const location = cleanStr(body.location, 120);
        if (!title || !isIsoDate(eventDate) || !isTime(eventTime) || !location) {
          return errRes(400, 'Preencha corretamente evento, data, hora e local.');
        }
        await db
          .prepare("UPDATE agenda_events SET title = ?, event_date = ?, event_time = ?, location = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(title, eventDate, eventTime, location, id)
          .run();
        const item = await db.prepare('SELECT * FROM agenda_events WHERE id = ?').bind(id).first();
        return jsonRes({ item });
      }
      if (method === 'DELETE') {
        if (!canModifyRecord(user, 'agenda', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode excluí-lo.');
        }
        await db.prepare('DELETE FROM agenda_events WHERE id = ?').bind(id).run();
        return jsonRes({ ok: true });
      }
    }

    // ==================== PEDIDOS DE ARTE ====================
    if (pathname === '/api/art-requests') {
      if (method === 'GET') {
        if (!hasPermission(user.role, 'art_requests', 'read')) return errRes(403, 'Sem permissão.');
        const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
        const status = cleanStr(searchParams.get('status'), 40);
        let rows =
          (
            await db
              .prepare(
                `SELECT a.*, u.name AS created_by_name
                 FROM art_requests a
                 LEFT JOIN users u ON u.id = a.created_by
                 ORDER BY a.deadline ASC, a.id DESC`
              )
              .all()
          ).results || [];
        if (status) rows = rows.filter((r) => r.status === status);
        if (q) {
          rows = rows.filter((r) =>
            `${r.title} ${r.ministry} ${r.format} ${r.assignee} ${r.status} ${r.briefing}`.toLowerCase().includes(q)
          );
        }
        return jsonRes({ items: rows });
      }
      if (method === 'POST') {
        if (!hasPermission(user.role, 'art_requests', 'create')) return errRes(403, 'Sem permissão.');
        const body = await parseJson(request);
        const title = cleanStr(body.title, 160);
        const deadline = cleanStr(body.deadline, 10);
        const ministry = cleanStr(body.ministry, 100);
        const format = cleanStr(body.format, 40);
        const assignee = cleanStr(body.assignee, 100) || 'Comunicação';
        const status = ALLOWED_VALUES.artStatuses.includes(body.status) ? body.status : 'Recebido';
        const briefing = cleanStr(body.briefing, 2000);
        if (!title || !isIsoDate(deadline) || !ministry || !ALLOWED_VALUES.artFormats.includes(format) || !briefing) {
          return errRes(400, 'Preencha todos os campos obrigatórios do pedido de arte.');
        }
        const info = await db
          .prepare(
            'INSERT INTO art_requests (title, deadline, ministry, format, assignee, status, briefing, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .bind(title, deadline, ministry, format, assignee, status, briefing, user.id)
          .run();
        const item = await db.prepare('SELECT * FROM art_requests WHERE id = ?').bind(info.meta?.last_row_id).first();
        return jsonRes({ item }, 201);
      }
    }

    const artIdMatch = pathname.match(/^\/api\/art-requests\/(\d+)$/);
    if (artIdMatch) {
      const id = parseId(artIdMatch[1]);
      if (!id) return errRes(400, 'ID inválido.');
      const existing = await db.prepare('SELECT id, created_by FROM art_requests WHERE id = ?').bind(id).first();
      if (!existing) return errRes(404, 'Pedido de arte não encontrado.');

      if (method === 'PUT') {
        if (!canModifyRecord(user, 'art_requests', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
        }
        const body = await parseJson(request);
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
          return errRes(400, 'Dados inválidos para o pedido de arte.');
        }
        await db
          .prepare(
            `UPDATE art_requests
             SET title = ?, deadline = ?, ministry = ?, format = ?, assignee = ?, status = ?, briefing = ?, updated_at = datetime('now')
             WHERE id = ?`
          )
          .bind(title, deadline, ministry, format, assignee, status, briefing, id)
          .run();
        const item = await db.prepare('SELECT * FROM art_requests WHERE id = ?').bind(id).first();
        return jsonRes({ item });
      }
      if (method === 'PATCH') {
        if (!canModifyRecord(user, 'art_requests', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
        }
        const body = await parseJson(request);
        if (!ALLOWED_VALUES.artStatuses.includes(body.status)) return errRes(400, 'Situação inválida.');
        await db
          .prepare("UPDATE art_requests SET status = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(body.status, id)
          .run();
        const item = await db.prepare('SELECT * FROM art_requests WHERE id = ?').bind(id).first();
        return jsonRes({ item });
      }
      if (method === 'DELETE') {
        if (!canModifyRecord(user, 'art_requests', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode excluí-lo.');
        }
        await db.prepare('DELETE FROM art_requests WHERE id = ?').bind(id).run();
        return jsonRes({ ok: true });
      }
    }

    // ==================== PLANEJAMENTO SEMESTRAL ====================
    if (pathname === '/api/plans') {
      if (method === 'GET') {
        if (!hasPermission(user.role, 'plans', 'read')) return errRes(403, 'Sem permissão.');
        const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
        const period = cleanStr(searchParams.get('period'), 30);
        let rows =
          (
            await db
              .prepare(
                `SELECT p.*, u.name AS created_by_name
                 FROM semester_plans p
                 LEFT JOIN users u ON u.id = p.created_by
                 ORDER BY p.period ASC, p.id DESC`
              )
              .all()
          ).results || [];
        if (period) rows = rows.filter((r) => r.period === period);
        if (q) rows = rows.filter((r) => `${r.project} ${r.period} ${r.team} ${r.objective}`.toLowerCase().includes(q));
        return jsonRes({ items: rows });
      }
      if (method === 'POST') {
        if (!hasPermission(user.role, 'plans', 'create')) return errRes(403, 'Sem permissão.');
        const body = await parseJson(request);
        const project = cleanStr(body.project, 160);
        const period = cleanStr(body.period, 40);
        const team = cleanStr(body.team, 100);
        const objective = cleanStr(body.objective, 2000);
        if (!project || !ALLOWED_VALUES.planPeriods.includes(period) || !team || !objective) {
          return errRes(400, 'Preencha projeto, período, equipe e objetivo.');
        }
        const info = await db
          .prepare('INSERT INTO semester_plans (project, period, team, objective, created_by) VALUES (?, ?, ?, ?, ?)')
          .bind(project, period, team, objective, user.id)
          .run();
        const item = await db.prepare('SELECT * FROM semester_plans WHERE id = ?').bind(info.meta?.last_row_id).first();
        return jsonRes({ item }, 201);
      }
    }

    const planIdMatch = pathname.match(/^\/api\/plans\/(\d+)$/);
    if (planIdMatch) {
      const id = parseId(planIdMatch[1]);
      if (!id) return errRes(400, 'ID inválido.');
      const existing = await db.prepare('SELECT id, created_by FROM semester_plans WHERE id = ?').bind(id).first();
      if (!existing) return errRes(404, 'Planejamento não encontrado.');

      if (method === 'PUT') {
        if (!canModifyRecord(user, 'plans', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
        }
        const body = await parseJson(request);
        const project = cleanStr(body.project, 160);
        const period = cleanStr(body.period, 40);
        const team = cleanStr(body.team, 100);
        const objective = cleanStr(body.objective, 2000);
        if (!project || !ALLOWED_VALUES.planPeriods.includes(period) || !team || !objective) {
          return errRes(400, 'Dados inválidos para o planejamento.');
        }
        await db
          .prepare("UPDATE semester_plans SET project = ?, period = ?, team = ?, objective = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(project, period, team, objective, id)
          .run();
        const item = await db.prepare('SELECT * FROM semester_plans WHERE id = ?').bind(id).first();
        return jsonRes({ item });
      }
      if (method === 'DELETE') {
        if (!canModifyRecord(user, 'plans', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode excluí-lo.');
        }
        await db.prepare('DELETE FROM semester_plans WHERE id = ?').bind(id).run();
        return jsonRes({ ok: true });
      }
    }

    // ==================== ESCALAS ====================
    if (pathname === '/api/schedules') {
      if (method === 'GET') {
        if (!hasPermission(user.role, 'schedules', 'read')) return errRes(403, 'Sem permissão.');
        const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
        let rows =
          (
            await db
              .prepare(
                `SELECT s.*, u.name AS created_by_name
                 FROM schedules s
                 LEFT JOIN users u ON u.id = s.created_by
                 ORDER BY s.schedule_date ASC, s.schedule_time ASC, s.id DESC`
              )
              .all()
          ).results || [];
        if (q) rows = rows.filter((r) => `${r.team} ${r.schedule_date} ${r.schedule_time} ${r.members}`.toLowerCase().includes(q));
        return jsonRes({ items: rows });
      }
      if (method === 'POST') {
        if (!hasPermission(user.role, 'schedules', 'create')) return errRes(403, 'Sem permissão.');
        const body = await parseJson(request);
        const team = cleanStr(body.team, 120);
        const scheduleDate = cleanStr(body.schedule_date, 10);
        const scheduleTime = cleanStr(body.schedule_time, 5);
        const members = cleanStr(body.members, 500);
        if (!team || !isIsoDate(scheduleDate) || !isTime(scheduleTime) || !members) {
          return errRes(400, 'Preencha equipe, data, hora e escalados.');
        }
        const info = await db
          .prepare('INSERT INTO schedules (team, schedule_date, schedule_time, members, created_by) VALUES (?, ?, ?, ?, ?)')
          .bind(team, scheduleDate, scheduleTime, members, user.id)
          .run();
        const item = await db.prepare('SELECT * FROM schedules WHERE id = ?').bind(info.meta?.last_row_id).first();
        return jsonRes({ item }, 201);
      }
    }

    const scheduleIdMatch = pathname.match(/^\/api\/schedules\/(\d+)$/);
    if (scheduleIdMatch) {
      const id = parseId(scheduleIdMatch[1]);
      if (!id) return errRes(400, 'ID inválido.');
      const existing = await db.prepare('SELECT id, created_by FROM schedules WHERE id = ?').bind(id).first();
      if (!existing) return errRes(404, 'Escala não encontrada.');

      if (method === 'PUT') {
        if (!canModifyRecord(user, 'schedules', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
        }
        const body = await parseJson(request);
        const team = cleanStr(body.team, 120);
        const scheduleDate = cleanStr(body.schedule_date, 10);
        const scheduleTime = cleanStr(body.schedule_time, 5);
        const members = cleanStr(body.members, 500);
        if (!team || !isIsoDate(scheduleDate) || !isTime(scheduleTime) || !members) {
          return errRes(400, 'Dados inválidos para a escala.');
        }
        await db
          .prepare("UPDATE schedules SET team = ?, schedule_date = ?, schedule_time = ?, members = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(team, scheduleDate, scheduleTime, members, id)
          .run();
        const item = await db.prepare('SELECT * FROM schedules WHERE id = ?').bind(id).first();
        return jsonRes({ item });
      }
      if (method === 'DELETE') {
        if (!canModifyRecord(user, 'schedules', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode excluí-lo.');
        }
        await db.prepare('DELETE FROM schedules WHERE id = ?').bind(id).run();
        return jsonRes({ ok: true });
      }
    }

    // ==================== ATAS DE REUNIÕES ====================
    if (pathname === '/api/minutes') {
      if (method === 'GET') {
        if (!hasPermission(user.role, 'minutes', 'read')) return errRes(403, 'Sem permissão.');
        const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
        const year = cleanStr(searchParams.get('year'), 4);
        const yearsRows = (await db.prepare('SELECT DISTINCT substr(meeting_date, 1, 4) AS y FROM minutes ORDER BY y DESC').all()).results || [];
        const years = [...new Set(['2028', '2027', '2026', ...yearsRows.map((r) => r.y)])].sort().reverse();

        let rows =
          (
            await db
              .prepare(
                `SELECT m.id, m.title, m.meeting_date, m.meeting_type, m.agenda, m.file_id, m.created_by, u.name AS created_by_name, f.original_name AS file_name, f.size_bytes
                 FROM minutes m
                 LEFT JOIN files f ON f.id = m.file_id
                 LEFT JOIN users u ON u.id = m.created_by
                 ORDER BY m.meeting_date DESC, m.id DESC`
              )
              .all()
          ).results || [];

        if (year && year !== 'all') rows = rows.filter((r) => r.meeting_date.startsWith(year));
        if (q) rows = rows.filter((r) => `${r.title} ${r.meeting_date} ${r.meeting_type} ${r.agenda}`.toLowerCase().includes(q));
        return jsonRes({ items: rows, years });
      }
      if (method === 'POST') {
        if (!hasPermission(user.role, 'minutes', 'create')) return errRes(403, 'Sem permissão para anexar atas.');
        const { fields, files } = await parseBodyOrForm(request);
        const title = cleanStr(fields.title, 180);
        const meetingDate = cleanStr(fields.meeting_date, 10);
        const meetingType = cleanStr(fields.meeting_type, 40);
        const agenda = cleanStr(fields.agenda, 1500);
        if (!title || !isIsoDate(meetingDate) || !ALLOWED_VALUES.minuteTypes.includes(meetingType) || !agenda) {
          return errRes(400, 'Preencha número/título, data, tipo e pauta da ata.');
        }

        let fileId = null;
        if (files.pdf) {
          const saved = await savePrivateFile(env, {
            bytes: files.pdf.bytes,
            originalName: files.pdf.originalName,
            category: 'minutes_pdf',
            uploadedBy: user.id
          });
          fileId = saved.id;
        }

        const info = await db
          .prepare('INSERT INTO minutes (title, meeting_date, meeting_type, agenda, file_id, created_by) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(title, meetingDate, meetingType, agenda, fileId, user.id)
          .run();
        const item = await db
          .prepare(
            `SELECT m.*, f.original_name AS file_name, f.size_bytes
             FROM minutes m LEFT JOIN files f ON f.id = m.file_id WHERE m.id = ?`
          )
          .bind(info.meta?.last_row_id)
          .first();
        return jsonRes({ item }, 201);
      }
    }

    const minuteIdMatch = pathname.match(/^\/api\/minutes\/(\d+)$/);
    if (minuteIdMatch) {
      const id = parseId(minuteIdMatch[1]);
      if (!id) return errRes(400, 'ID inválido.');
      const existing = await db.prepare('SELECT * FROM minutes WHERE id = ?').bind(id).first();
      if (!existing) return errRes(404, 'Ata não encontrada.');

      if (method === 'PUT') {
        if (!canModifyRecord(user, 'minutes', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
        }
        const { fields, files } = await parseBodyOrForm(request);
        const title = cleanStr(fields.title, 180);
        const meetingDate = cleanStr(fields.meeting_date, 10);
        const meetingType = cleanStr(fields.meeting_type, 40);
        const agenda = cleanStr(fields.agenda, 1500);
        if (!title || !isIsoDate(meetingDate) || !ALLOWED_VALUES.minuteTypes.includes(meetingType) || !agenda) {
          return errRes(400, 'Dados inválidos para a ata.');
        }

        let fileId = existing.file_id;
        if (files.pdf) {
          const saved = await savePrivateFile(env, {
            bytes: files.pdf.bytes,
            originalName: files.pdf.originalName,
            category: 'minutes_pdf',
            uploadedBy: user.id
          });
          if (existing.file_id) await deletePrivateFile(env, existing.file_id);
          fileId = saved.id;
        }

        await db
          .prepare(
            `UPDATE minutes
             SET title = ?, meeting_date = ?, meeting_type = ?, agenda = ?, file_id = ?, updated_at = datetime('now')
             WHERE id = ?`
          )
          .bind(title, meetingDate, meetingType, agenda, fileId, id)
          .run();
        const item = await db
          .prepare(
            `SELECT m.*, f.original_name AS file_name, f.size_bytes
             FROM minutes m LEFT JOIN files f ON f.id = m.file_id WHERE m.id = ?`
          )
          .bind(id)
          .first();
        return jsonRes({ item });
      }
      if (method === 'DELETE') {
        if (!canModifyRecord(user, 'minutes', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode excluí-lo.');
        }
        await db.prepare('DELETE FROM minutes WHERE id = ?').bind(id).run();
        if (existing.file_id) await deletePrivateFile(env, existing.file_id);
        return jsonRes({ ok: true });
      }
    }

    // ==================== DIRETORIA DA IGREJA ====================
    if (pathname === '/api/directory') {
      if (method === 'GET') {
        if (!hasPermission(user.role, 'directory', 'read')) return errRes(403, 'Sem permissão.');
        const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
        const year = cleanStr(searchParams.get('year'), 4);
        const group = cleanStr(searchParams.get('group'), 40);

        const yearsRows = (await db.prepare('SELECT DISTINCT year AS y FROM directory_members ORDER BY y DESC').all()).results || [];
        const years = [...new Set(['2028', '2027', '2026', ...yearsRows.map((r) => r.y)])].sort().reverse();

        let rows =
          (
            await db
              .prepare(
                `SELECT d.id, d.name, d.year, d.group_name, d.role_title, d.photo_file_id, d.created_by, u.name AS created_by_name
                 FROM directory_members d
                 LEFT JOIN users u ON u.id = d.created_by
                 ORDER BY d.id ASC`
              )
              .all()
          ).results || [];

        if (year && year !== 'all') rows = rows.filter((r) => r.year === year);
        if (group) rows = rows.filter((r) => r.group_name === group);
        if (q) rows = rows.filter((r) => `${r.name} ${r.role_title} ${r.group_name} ${r.year}`.toLowerCase().includes(q));
        return jsonRes({ items: rows, years });
      }
      if (method === 'POST') {
        if (!hasPermission(user.role, 'directory', 'create')) return errRes(403, 'Sem permissão.');
        const { fields, files } = await parseBodyOrForm(request);
        const name = cleanStr(fields.name, 140);
        const year = cleanStr(fields.year, 4);
        const groupName = cleanStr(fields.group_name, 40);
        const roleTitle = cleanStr(fields.role_title, 120);
        if (!name || !/^\d{4}$/.test(year) || !ALLOWED_VALUES.directoryGroups.includes(groupName) || !roleTitle) {
          return errRes(400, 'Preencha nome, ano (4 dígitos), grupo e cargo/função.');
        }

        let photoFileId = null;
        if (files.photo) {
          const saved = await savePrivateFile(env, {
            bytes: files.photo.bytes,
            originalName: files.photo.originalName,
            category: 'directory_photo',
            uploadedBy: user.id
          });
          photoFileId = saved.id;
        }

        const info = await db
          .prepare(
            'INSERT INTO directory_members (name, year, group_name, role_title, photo_file_id, created_by) VALUES (?, ?, ?, ?, ?, ?)'
          )
          .bind(name, year, groupName, roleTitle, photoFileId, user.id)
          .run();
        const item = await db.prepare('SELECT * FROM directory_members WHERE id = ?').bind(info.meta?.last_row_id).first();
        return jsonRes({ item }, 201);
      }
    }

    const dirIdMatch = pathname.match(/^\/api\/directory\/(\d+)$/);
    if (dirIdMatch) {
      const id = parseId(dirIdMatch[1]);
      if (!id) return errRes(400, 'ID inválido.');
      const existing = await db.prepare('SELECT * FROM directory_members WHERE id = ?').bind(id).first();
      if (!existing) return errRes(404, 'Registro não encontrado.');

      if (method === 'PUT') {
        if (!canModifyRecord(user, 'directory', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
        }
        const { fields, files } = await parseBodyOrForm(request);
        const name = cleanStr(fields.name, 140);
        const year = cleanStr(fields.year, 4);
        const groupName = cleanStr(fields.group_name, 40);
        const roleTitle = cleanStr(fields.role_title, 120);
        const removePhoto = fields.remove_photo === 'true' || fields.remove_photo === true;
        if (!name || !/^\d{4}$/.test(year) || !ALLOWED_VALUES.directoryGroups.includes(groupName) || !roleTitle) {
          return errRes(400, 'Dados inválidos para o membro da diretoria.');
        }

        let photoFileId = existing.photo_file_id;
        if (files.photo) {
          const saved = await savePrivateFile(env, {
            bytes: files.photo.bytes,
            originalName: files.photo.originalName,
            category: 'directory_photo',
            uploadedBy: user.id
          });
          if (existing.photo_file_id) await deletePrivateFile(env, existing.photo_file_id);
          photoFileId = saved.id;
        } else if (removePhoto && existing.photo_file_id) {
          await deletePrivateFile(env, existing.photo_file_id);
          photoFileId = null;
        }

        await db
          .prepare(
            `UPDATE directory_members
             SET name = ?, year = ?, group_name = ?, role_title = ?, photo_file_id = ?, updated_at = datetime('now')
             WHERE id = ?`
          )
          .bind(name, year, groupName, roleTitle, photoFileId, id)
          .run();
        const item = await db.prepare('SELECT * FROM directory_members WHERE id = ?').bind(id).first();
        return jsonRes({ item });
      }
      if (method === 'DELETE') {
        if (!canModifyRecord(user, 'directory', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode excluí-lo.');
        }
        await db.prepare('DELETE FROM directory_members WHERE id = ?').bind(id).run();
        if (existing.photo_file_id) await deletePrivateFile(env, existing.photo_file_id);
        return jsonRes({ ok: true });
      }
    }

    // ==================== COMUNICADOS ====================
    if (pathname === '/api/notices') {
      if (method === 'GET') {
        if (!hasPermission(user.role, 'notices', 'read')) return errRes(403, 'Sem permissão.');
        const q = cleanStr(searchParams.get('q'), 100).toLowerCase();
        let rows =
          (
            await db
              .prepare(
                `SELECT n.*, u.name AS created_by_name
                 FROM notices n
                 LEFT JOIN users u ON u.id = n.created_by
                 ORDER BY n.notice_date DESC, n.id DESC`
              )
              .all()
          ).results || [];
        if (q) rows = rows.filter((r) => `${r.subject} ${r.notice_date} ${r.audience} ${r.message} ${r.author_label}`.toLowerCase().includes(q));
        return jsonRes({ items: rows });
      }
      if (method === 'POST') {
        if (!hasPermission(user.role, 'notices', 'create')) return errRes(403, 'Sem permissão.');
        const body = await parseJson(request);
        const subject = cleanStr(body.subject, 180);
        const noticeDate = cleanStr(body.notice_date, 10);
        const audience = cleanStr(body.audience, 60);
        const message = cleanStr(body.message, 4000);
        const authorLabel = user.role === 'pastor' ? 'Pastor' : user.roleShortLabel;
        if (!subject || !isIsoDate(noticeDate) || !ALLOWED_VALUES.noticeAudiences.includes(audience) || !message) {
          return errRes(400, 'Preencha assunto, data, destinatários e mensagem do comunicado.');
        }
        const info = await db
          .prepare('INSERT INTO notices (subject, notice_date, audience, message, author_label, created_by) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(subject, noticeDate, audience, message, authorLabel, user.id)
          .run();
        const item = await db.prepare('SELECT * FROM notices WHERE id = ?').bind(info.meta?.last_row_id).first();
        return jsonRes({ item }, 201);
      }
    }

    const noticeIdMatch = pathname.match(/^\/api\/notices\/(\d+)$/);
    if (noticeIdMatch) {
      const id = parseId(noticeIdMatch[1]);
      if (!id) return errRes(400, 'ID inválido.');
      const existing = await db.prepare('SELECT id, created_by FROM notices WHERE id = ?').bind(id).first();
      if (!existing) return errRes(404, 'Comunicado não encontrado.');

      if (method === 'PUT') {
        if (!canModifyRecord(user, 'notices', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode editá-lo.');
        }
        const body = await parseJson(request);
        const subject = cleanStr(body.subject, 180);
        const noticeDate = cleanStr(body.notice_date, 10);
        const audience = cleanStr(body.audience, 60);
        const message = cleanStr(body.message, 4000);
        if (!subject || !isIsoDate(noticeDate) || !ALLOWED_VALUES.noticeAudiences.includes(audience) || !message) {
          return errRes(400, 'Dados inválidos para o comunicado.');
        }
        await db
          .prepare("UPDATE notices SET subject = ?, notice_date = ?, audience = ?, message = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(subject, noticeDate, audience, message, id)
          .run();
        const item = await db.prepare('SELECT * FROM notices WHERE id = ?').bind(id).first();
        return jsonRes({ item });
      }
      if (method === 'DELETE') {
        if (!canModifyRecord(user, 'notices', existing.created_by)) {
          return errRes(403, 'Apenas quem lançou este registro ou o Administrador Geral pode excluí-lo.');
        }
        await db.prepare('DELETE FROM notices WHERE id = ?').bind(id).run();
        return jsonRes({ ok: true });
      }
    }

    // ==================== GESTÃO DE USUÁRIOS (Admin Geral) ====================
    if (pathname === '/api/users') {
      if (method === 'GET') {
        if (!hasPermission(user.role, 'users', 'read')) return errRes(403, 'Sem permissão.');
        const rows =
          (await db.prepare('SELECT id, name, email, role, active, created_at FROM users ORDER BY id ASC').all()).results || [];
        return jsonRes({
          items: rows.map((u) => ({ ...u, active: Boolean(u.active), roleLabel: ROLE_META[u.role]?.label || u.role }))
        });
      }
      if (method === 'POST') {
        if (!hasPermission(user.role, 'users', 'create')) return errRes(403, 'Sem permissão.');
        const body = await parseJson(request);
        const name = cleanStr(body.name, 140);
        const email = cleanStr(body.email, 160).toLowerCase();
        const password = String(body.password ?? '');
        const role = cleanStr(body.role, 30);
        if (!name || !email.includes('@') || password.length < 6 || !ROLES.includes(role)) {
          return errRes(400, 'Informe nome, e-mail válido, senha (mín. 6 caracteres) e perfil.');
        }
        const dup = await db.prepare('SELECT id FROM users WHERE lower(email) = ?').bind(email).first();
        if (dup) return errRes(409, 'Já existe um usuário cadastrado com este e-mail.');

        const info = await db
          .prepare('INSERT INTO users (name, email, password_hash, role, active) VALUES (?, ?, ?, ?, 1)')
          .bind(name, email, await hashPassword(password), role)
          .run();
        const created = await db
          .prepare('SELECT id, name, email, role, active, created_at FROM users WHERE id = ?')
          .bind(info.meta?.last_row_id)
          .first();
        return jsonRes(
          { item: { ...created, active: Boolean(created.active), roleLabel: ROLE_META[created.role]?.label || created.role } },
          201
        );
      }
    }

    const userIdMatch = pathname.match(/^\/api\/users\/(\d+)$/);
    if (userIdMatch) {
      const id = parseId(userIdMatch[1]);
      if (!id) return errRes(400, 'ID inválido.');
      const existing = await db.prepare('SELECT id, name, email, role, active FROM users WHERE id = ?').bind(id).first();
      if (!existing) return errRes(404, 'Usuário não encontrado.');

      if (method === 'PUT') {
        if (!hasPermission(user.role, 'users', 'update')) return errRes(403, 'Sem permissão.');
        const body = await parseJson(request);
        const name = cleanStr(body.name ?? existing.name, 140);
        const role = cleanStr(body.role ?? existing.role, 30);
        const active = body.active !== undefined ? (body.active ? 1 : 0) : existing.active;
        const newPassword = body.password ? String(body.password) : '';

        if (!name || !ROLES.includes(role)) return errRes(400, 'Nome ou perfil inválido.');
        if (id === user.id && (!active || role !== 'pastor')) {
          return errRes(400, 'Você não pode desativar ou remover o perfil administrador da sua própria conta.');
        }
        if (newPassword && newPassword.length < 6) {
          return errRes(400, 'A nova senha deve ter pelo menos 6 caracteres.');
        }

        if (newPassword) {
          await db
            .prepare('UPDATE users SET name = ?, role = ?, active = ?, password_hash = ? WHERE id = ?')
            .bind(name, role, active, await hashPassword(newPassword), id)
            .run();
        } else {
          await db.prepare('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?').bind(name, role, active, id).run();
        }
        if (!active) await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();

        const updated = await db
          .prepare('SELECT id, name, email, role, active, created_at FROM users WHERE id = ?')
          .bind(id)
          .first();
        return jsonRes({
          item: { ...updated, active: Boolean(updated.active), roleLabel: ROLE_META[updated.role]?.label || updated.role }
        });
      }
      if (method === 'DELETE') {
        if (!hasPermission(user.role, 'users', 'delete')) return errRes(403, 'Sem permissão.');
        if (id === user.id) return errRes(400, 'Você não pode excluir sua própria conta.');
        await db.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
        return jsonRes({ ok: true });
      }
    }

    return errRes(404, 'Rota da API não encontrada.');
  } catch (err) {
    const status = err?.statusCode || 500;
    const message = status >= 500 ? 'Erro interno do servidor.' : err.message;
    if (status >= 500) console.error('[Portal IECVK CF]', err);
    return errRes(status, message);
  }
}
