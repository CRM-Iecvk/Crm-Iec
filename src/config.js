import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const DATA_DIR = process.env.IECVK_DATA_DIR || path.join(ROOT_DIR, 'data');
export const DB_PATH = process.env.IECVK_DB_PATH || path.join(DATA_DIR, 'iecvk.sqlite');
export const STORAGE_DIR = process.env.IECVK_STORAGE_DIR || path.join(ROOT_DIR, 'storage', 'private');

export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');

export const INITIAL_ADMIN = {
  name: process.env.ADMIN_NAME || 'Pr. Roberto Mendes',
  email: (process.env.ADMIN_EMAIL || 'pastor@iecvk.org.br').toLowerCase(),
  password: process.env.ADMIN_PASSWORD || 'iecvk2027'
};

export const SESSION_COOKIE = 'iecvk_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

export const ROLES = ['pastor', 'diretoria', 'lideranca', 'comunicacao'];

export const ROLE_META = {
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
    description: 'Visualiza todas as informações do portal e lança em agenda, pedidos de arte, planejamento, escalas e comunicados; edita e exclui apenas seus próprios lançamentos.'
  },
  comunicacao: {
    label: 'Comunicação',
    shortLabel: 'Comunicação',
    description: 'Visualiza todas as informações do portal e lança em pedidos de arte, agenda e comunicados; edita e exclui apenas seus próprios lançamentos.'
  }
};

export const PERMISSIONS = {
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
    notices: { read: true, create: true, update: false, delete: false },
    users: { read: false, create: false, update: false, delete: false }
  },
  comunicacao: {
    agenda: { read: true, create: true, update: false, delete: false },
    art_requests: { read: true, create: true, update: false, delete: false },
    plans: { read: true, create: false, update: false, delete: false },
    schedules: { read: true, create: false, update: false, delete: false },
    minutes: { read: true, create: false, update: false, delete: false },
    directory: { read: true, create: false, update: false, delete: false },
    notices: { read: true, create: true, update: false, delete: false },
    users: { read: false, create: false, update: false, delete: false }
  }
};

export function hasPermission(role, resource, action) {
  return Boolean(PERMISSIONS[role]?.[resource]?.[action]);
}

export function canModifyRecord(user, resource, recordCreatedBy) {
  if (!user) return false;
  // Administrador Geral pode editar e excluir qualquer registro de qualquer conta
  if (user.role === 'pastor' && hasPermission(user.role, resource, 'delete')) {
    return true;
  }
  // Contas pessoais só podem editar e excluir aquilo que elas mesmas lançaram
  if (recordCreatedBy != null && Number(recordCreatedBy) === Number(user.id)) {
    return true;
  }
  return false;
}

export function canDeleteRecord(user, resource, recordCreatedBy) {
  return canModifyRecord(user, resource, recordCreatedBy);
}

export function canViewNotice() {
  // Todas as informações do portal são compartilhadas entre os membros autenticados
  return true;
}

export const ALLOWED_VALUES = {
  directoryGroups: ['Diretoria', 'Liderança', 'Presbitério'],
  minuteTypes: ['Ordinária', 'Extraordinária'],
  noticeAudiences: ['Liderança e Diretoria Geral', 'Liderança', 'Diretoria Geral'],
  planPeriods: ['1º semestre', '2º semestre'],
  artFormats: ['Feed', 'Stories', 'Telão', 'Impresso'],
  artStatuses: ['Recebido', 'Em produção', 'Entregue']
};
