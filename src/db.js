import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, INITIAL_ADMIN } from './config.js';
import { hashPassword } from './auth.js';
import { buildSampleMinutePdf, savePrivateFile } from './storage.js';

export function initDatabase(dbPath = DB_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('pastor', 'diretoria', 'lideranca', 'comunicacao')),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      storage_name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('minutes_pdf', 'directory_photo')),
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS agenda_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time TEXT NOT NULL,
      location TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS art_requests (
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
    );

    CREATE TABLE IF NOT EXISTS semester_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project TEXT NOT NULL,
      period TEXT NOT NULL,
      team TEXT NOT NULL,
      objective TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team TEXT NOT NULL,
      schedule_date TEXT NOT NULL,
      schedule_time TEXT NOT NULL,
      members TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS minutes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      meeting_date TEXT NOT NULL,
      meeting_type TEXT NOT NULL,
      agenda TEXT NOT NULL,
      file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS directory_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      year TEXT NOT NULL,
      group_name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      photo_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      notice_date TEXT NOT NULL,
      audience TEXT NOT NULL,
      message TEXT NOT NULL,
      author_label TEXT NOT NULL DEFAULT 'Pastor',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_agenda_date ON agenda_events(event_date, event_time);
    CREATE INDEX IF NOT EXISTS idx_minutes_date ON minutes(meeting_date DESC);
    CREATE INDEX IF NOT EXISTS idx_directory_year ON directory_members(year, group_name);
    CREATE INDEX IF NOT EXISTS idx_notices_date ON notices(notice_date DESC);
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount > 0) return;

  const insertUser = db.prepare(
    'INSERT INTO users (name, email, password_hash, role, active) VALUES (?, ?, ?, ?, 1)'
  );

  // Cria apenas a conta do Administrador Geral (configurável via variáveis de ambiente)
  const pastorId = Number(
    insertUser.run(
      INITIAL_ADMIN.name,
      INITIAL_ADMIN.email,
      hashPassword(INITIAL_ADMIN.password),
      'pastor'
    ).lastInsertRowid
  );

  // 1. Agenda
  const insertEvent = db.prepare(
    'INSERT INTO agenda_events (title, event_date, event_time, location, created_by) VALUES (?, ?, ?, ?, ?)'
  );
  const sampleEvents = [
    ['Escola Bíblica Dominical', '2027-03-07', '10:00', 'Templo'],
    ['Culto de domingo', '2027-03-07', '18:00', 'Templo'],
    ['Culto de quinta-feira', '2027-03-11', '19:30', 'Templo'],
    ['Classe de batismo', '2027-03-14', '10:00', 'Sala 1']
  ];
  for (const [title, date, time, location] of sampleEvents) {
    insertEvent.run(title, date, time, location, pastorId);
  }

  // 2. Pedidos de arte
  const insertArt = db.prepare(
    'INSERT INTO art_requests (title, deadline, ministry, format, assignee, status, briefing, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const sampleArts = [
    ['Culto de Missões', '2027-03-12', 'Missões', 'Feed', 'Comunicação', 'Em produção', 'Convite para o culto.'],
    ['Classe de batismo', '2027-03-08', 'EBD', 'Stories', 'Comunicação', 'Recebido', 'Divulgação das inscrições.']
  ];
  for (const row of sampleArts) {
    insertArt.run(...row, pastorId);
  }

  // 3. Planejamento semestral
  const insertPlan = db.prepare(
    'INSERT INTO semester_plans (project, period, team, objective, created_by) VALUES (?, ?, ?, ?, ?)'
  );
  const samplePlans = [
    ['Formação de professores', '1º semestre', 'EBD', 'Organizar um encontro de capacitação.'],
    ['Encontro de jovens', '2º semestre', 'Juventude', 'Preparar o retiro.']
  ];
  for (const row of samplePlans) {
    insertPlan.run(...row, pastorId);
  }

  // 4. Escalas
  const insertSchedule = db.prepare(
    'INSERT INTO schedules (team, schedule_date, schedule_time, members, created_by) VALUES (?, ?, ?, ?, ?)'
  );
  const sampleSchedules = [
    ['Recepção', '2027-03-07', '18:00', 'Ana e Carlos'],
    ['Louvor', '2027-03-07', '18:00', 'Equipe A']
  ];
  for (const row of sampleSchedules) {
    insertSchedule.run(...row, pastorId);
  }

  // 5. Atas de Reuniões (com PDFs reais ilustrativos no armazenamento privado)
  const insertMinute = db.prepare(
    'INSERT INTO minutes (title, meeting_date, meeting_type, agenda, file_id, created_by) VALUES (?, ?, ?, ?, ?, ?)'
  );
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
    const pdfBuf = buildSampleMinutePdf({
      title: m.title,
      date: m.meeting_date.split('-').reverse().join('/'),
      type: m.meeting_type,
      agenda: m.agenda
    });
    const saved = savePrivateFile(db, {
      buffer: pdfBuf,
      originalName: m.filename,
      category: 'minutes_pdf',
      uploadedBy: pastorId
    });
    insertMinute.run(m.title, m.meeting_date, m.meeting_type, m.agenda, saved.id, pastorId);
  }

  // 6. Diretoria da Igreja
  const insertMember = db.prepare(
    'INSERT INTO directory_members (name, year, group_name, role_title, created_by) VALUES (?, ?, ?, ?, ?)'
  );
  const sampleMembers = [
    ['Carlos Lima', '2027', 'Diretoria', 'Presidente'],
    ['Ana Souza', '2027', 'Diretoria', 'Secretária'],
    ['Marcos Silva', '2027', 'Presbitério', 'Presbítero'],
    ['Clara Reis', '2027', 'Liderança', 'Escola Bíblica Dominical'],
    ['Daniel Alves', '2027', 'Liderança', 'Louvor'],
    ['Lucas Gomes', '2027', 'Presbitério', 'Presbítero']
  ];
  for (const row of sampleMembers) {
    insertMember.run(...row, pastorId);
  }

  // 7. Comunicados
  const insertNotice = db.prepare(
    'INSERT INTO notices (subject, notice_date, audience, message, author_label, created_by) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const sampleNotices = [
    [
      'Início da classe de batismo',
      '2027-03-05',
      'Liderança e Diretoria Geral',
      'A nova turma começa em 14 de março, às 10h, na sala 1. Peço aos líderes que encaminhem os nomes dos interessados à secretaria até o dia 11.',
      'Pastor'
    ],
    [
      'Reunião da diretoria',
      '2027-03-01',
      'Diretoria Geral',
      'Vamos revisar a programação do semestre. Enviem as pautas à secretaria até sexta-feira.',
      'Pastor'
    ]
  ];
  for (const row of sampleNotices) {
    insertNotice.run(...row, pastorId);
  }
}
