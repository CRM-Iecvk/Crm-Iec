const SECTIONS = [
  { key: 'dashboard', name: 'Visão geral', resource: null, action: '', desc: '' },
  { key: 'agenda', name: 'Agenda', resource: 'agenda', action: 'Novo evento', desc: 'Calendário de cultos, reuniões e atividades.' },
  { key: 'art_requests', name: 'Pedidos de arte', resource: 'art_requests', action: 'Novo pedido', desc: 'Acompanhe as solicitações à equipe de comunicação.' },
  { key: 'plans', name: 'Planejamento semestral', resource: 'plans', action: 'Novo plano', desc: 'Projetos e objetivos das equipes em 2027.' },
  { key: 'schedules', name: 'Escalas', resource: 'schedules', action: 'Nova escala', desc: 'Consulte quem vai servir em cada horário.' },
  { key: 'minutes', name: 'Atas de Reuniões', resource: 'minutes', action: 'Anexar ata', desc: 'Arquivo da secretaria com as atas das reuniões de membros.' },
  { key: 'directory', name: 'Diretoria da Igreja', resource: 'directory', action: 'Adicionar pessoa', desc: 'Consulte as fotos e funções de cada gestão.' },
  { key: 'notices', name: 'Comunicados', resource: 'notices', action: 'Novo comunicado', desc: 'Avisos e comunicados compartilhados entre os membros e a diretoria.' },
  { key: 'settings', name: 'Configurações', resource: null, action: '', desc: 'Preferências de acessibilidade, sua conta e gestão de acessos.' }
];

const ICONS = [
  'M3 10L12 3 21 10V21H15V14H9V21H3Z',
  'M3 5H21V21H3ZM3 10H21M7 3V7M17 3V7',
  'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z',
  'M4 3H20V21H4ZM8 8H16M8 12H16M8 16H13',
  'M3 6L5 8 9 4M12 6H21M3 13L5 15 9 11M12 13H21M4 20H21',
  'M5 2H14L20 8V22H5ZM14 2V8H20M9 12H16M9 16H16',
  'M9 3A4 4 0 1 0 9.01 3M2 21V19Q2 14 9 14T16 19V21M16 4Q23 8 16 11M18 15Q22 16 22 21',
  'M3 9H8L20 4V19L8 14H3ZM8 9V14M5 14L7 21H11L9 15',
  'M3 6H8M12 6H21M3 18H13M17 18H21M10 4A2 2 0 1 0 10.01 4M15 16A2 2 0 1 0 15.01 16'
];

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const DOW_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const TODAY_NOW = new Date();
const TODAY_ISO = `${TODAY_NOW.getFullYear()}-${String(TODAY_NOW.getMonth() + 1).padStart(2, '0')}-${String(TODAY_NOW.getDate()).padStart(2, '0')}`;

const state = {
  user: null,
  roles: {},
  options: {
    directoryGroups: ['Diretoria', 'Liderança', 'Presbitério'],
    minuteTypes: ['Ordinária', 'Extraordinária'],
    noticeAudiences: ['Liderança e Diretoria Geral', 'Liderança', 'Diretoria Geral'],
    planPeriods: ['1º semestre', '2º semestre'],
    artFormats: ['Feed', 'Stories', 'Telão', 'Impresso'],
    artStatuses: ['Recebido', 'Em produção', 'Entregue']
  },
  page: 0,
  focusDate: TODAY_ISO,
  calYear: TODAY_NOW.getFullYear(),
  calMonth: TODAY_NOW.getMonth(),
  calDay: '',
  search: '',
  filterYear: 'all',
  filterGroup: '',
  filterStatus: '',
  filterPeriod: '',
  cache: {
    dashboard: null,
    agendaAll: [],
    items: [],
    years: ['2028', '2027', '2026'],
    users: []
  }
};

// Elementos do DOM
const els = {
  authScreen: document.getElementById('authScreen'),
  appShell: document.getElementById('appShell'),
  loginForm: document.getElementById('loginForm'),
  loginEmail: document.getElementById('loginEmail'),
  loginPassword: document.getElementById('loginPassword'),
  loginError: document.getElementById('loginError'),
  loginSubmit: document.getElementById('loginSubmit'),
  tabLogin: document.getElementById('tabLogin'),
  tabRegister: document.getElementById('tabRegister'),
  registerForm: document.getElementById('registerForm'),
  registerName: document.getElementById('registerName'),
  registerEmail: document.getElementById('registerEmail'),
  registerPassword: document.getElementById('registerPassword'),
  registerError: document.getElementById('registerError'),
  registerSubmit: document.getElementById('registerSubmit'),
  brandHomeBtn: document.getElementById('brandHomeBtn'),
  sectionSearch: document.getElementById('sectionSearch'),
  pagesList: document.getElementById('pagesList'),
  noticesQuickBtn: document.getElementById('noticesQuickBtn'),
  userMenuBtn: document.getElementById('userMenuBtn'),
  userDropdown: document.getElementById('userDropdown'),
  userAvatar: document.getElementById('userAvatar'),
  userNameTop: document.getElementById('userNameTop'),
  userRoleTop: document.getElementById('userRoleTop'),
  userDropdownName: document.getElementById('userDropdownName'),
  userDropdownEmail: document.getElementById('userDropdownEmail'),
  userDropdownRole: document.getElementById('userDropdownRole'),
  goSettingsBtn: document.getElementById('goSettingsBtn'),
  logoutBtn: document.getElementById('logoutBtn'),
  mobileMenuBtn: document.getElementById('mobileMenuBtn'),
  menu: document.getElementById('menu'),
  pageHeader: document.getElementById('pageHeader'),
  view: document.getElementById('view'),
  modalBox: document.getElementById('modalBox'),
  toastStack: document.getElementById('toastStack')
};

// ==================== UTILITÁRIOS ====================

function esc(val) {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtDate(iso) {
  if (!iso || !iso.includes('-')) return iso || '';
  return iso.split('-').reverse().join('/');
}

function initials(name) {
  return String(name || 'US')
    .trim()
    .split(/\s+/)
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function iconSvg(idx) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${ICONS[idx]}"/></svg>`;
}

function trashIconSvg() {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>';
}

function can(resource, action) {
  if (!resource) return true;
  return Boolean(state.user?.permissions?.[resource]?.[action]);
}

function canEditItem(resource, item) {
  if (!resource || !state.user) return false;
  // Administrador Geral pode editar qualquer lançamento de qualquer conta
  if (state.user.role === 'pastor' && can(resource, 'update')) return true;
  // Contas pessoais só podem editar aquilo que elas mesmas lançaram
  if (item?.created_by != null && Number(item.created_by) === Number(state.user.id)) {
    return true;
  }
  return false;
}

function canDeleteItem(resource, item) {
  if (!resource || !state.user) return false;
  // Administrador Geral pode excluir qualquer lançamento de qualquer conta
  if (state.user.role === 'pastor' && can(resource, 'delete')) return true;
  // Contas pessoais só podem excluir aquilo que elas mesmas lançaram
  if (item?.created_by != null && Number(item.created_by) === Number(state.user.id)) {
    return true;
  }
  return false;
}

function authorLineHtml(item) {
  if (!item?.created_by) return '';
  const isOwn = Number(item.created_by) === Number(state.user?.id);
  if (isOwn) {
    return '<span class="author-line is-own">• Seu lançamento</span>';
  }
  if (item.created_by_name) {
    return `<span class="author-line">• Lançado por ${esc(item.created_by_name)}</span>`;
  }
  return '';
}

function deleteBtnHtml(id, label = 'Excluir') {
  return `<button type="button" class="btn sm danger-outline" data-delete="${id}">${trashIconSvg()}<span>${label}</span></button>`;
}

function showToast(message, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = message;
  els.toastStack.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

async function api(url, opts = {}) {
  const config = {
    credentials: 'same-origin',
    ...opts
  };
  if (config.body && !(config.body instanceof FormData) && typeof config.body === 'object') {
    config.headers = { 'Content-Type': 'application/json', ...(config.headers || {}) };
    config.body = JSON.stringify(config.body);
  }
  const res = await fetch(url, config);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/auth/login' && url !== '/api/auth/register') {
    state.user = null;
    renderAuthVisibility();
    throw new Error(data.error || 'Sessão expirada.');
  }
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível concluir a operação.');
  }
  return data;
}

// ==================== ACESSIBILIDADE ====================

function loadPreferences() {
  const large = localStorage.getItem('iecvk_large') === '1';
  const contrast = localStorage.getItem('iecvk_contrast') === '1';
  document.body.classList.toggle('large', large);
  document.body.classList.toggle('contrast', contrast);
}

// ==================== AUTENTICAÇÃO ====================

function renderAuthVisibility() {
  const loggedIn = Boolean(state.user);
  els.authScreen.classList.toggle('hidden', loggedIn);
  els.appShell.classList.toggle('hidden', !loggedIn);

  if (loggedIn) {
    els.userAvatar.textContent = initials(state.user.name);
    els.userNameTop.textContent = state.user.name;
    els.userRoleTop.textContent = state.user.roleShortLabel;
    els.userDropdownName.textContent = state.user.name;
    els.userDropdownEmail.textContent = state.user.email;
    els.userDropdownRole.textContent = state.user.roleLabel;
  }
}

async function checkSession() {
  try {
    const data = await api('/api/auth/me');
    if (data.authenticated && data.user) {
      state.user = data.user;
      if (data.roles) state.roles = data.roles;
      if (data.options) state.options = data.options;
      renderAuthVisibility();
      await navigate(0);
      return;
    }
  } catch {
    // segue para tela de login
  }
  state.user = null;
  renderAuthVisibility();
}

// ==================== NAVEGAÇÃO ====================

function renderRail() {
  els.menu.innerHTML = SECTIONS.map(
    (s, idx) => `
      <button type="button" class="${idx === state.page ? 'active' : ''}" data-nav="${idx}" aria-label="${esc(s.name)}" ${idx === state.page ? 'aria-current="page"' : ''}>
        ${iconSvg(idx)}
        <span class="rail-tip">${esc(s.name)}</span>
      </button>
    `
  ).join('');
}

async function navigate(pageIndex) {
  state.page = pageIndex;
  state.search = '';
  state.calDay = '';
  state.filterGroup = '';
  state.filterStatus = '';
  state.filterPeriod = '';
  els.menu.classList.remove('open');
  els.mobileMenuBtn.classList.remove('open');
  els.mobileMenuBtn.setAttribute('aria-expanded', 'false');
  els.mobileMenuBtn.textContent = 'Menu';
  els.userDropdown.classList.add('hidden');
  renderRail();

  const sec = SECTIONS[pageIndex];
  if (pageIndex === 0) {
    els.pageHeader.innerHTML = '';
  } else {
    const canCreate = sec.resource && sec.action && can(sec.resource, 'create');
    els.pageHeader.innerHTML = `
      <div>
        <span class="eyebrow">Igreja Congregacional de Vila Kennedy</span>
        <h1>${esc(sec.name)}</h1>
        ${sec.desc ? `<p class="page-subtitle">${esc(sec.desc)}</p>` : ''}
      </div>
      ${canCreate ? `<button type="button" class="btn primary" id="primaryCreateBtn">+ ${esc(sec.action)}</button>` : ''}
    `;
    document.getElementById('primaryCreateBtn')?.addEventListener('click', () => openFormModal(null));
  }

  await loadAndRenderView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadAndRenderView() {
  try {
    switch (state.page) {
      case 0:
        await renderDashboard();
        break;
      case 1:
        await renderAgenda();
        break;
      case 2:
        await renderArtRequests();
        break;
      case 3:
        await renderPlans();
        break;
      case 4:
        await renderSchedules();
        break;
      case 5:
        await renderMinutes();
        break;
      case 6:
        await renderDirectory();
        break;
      case 7:
        await renderNotices();
        break;
      case 8:
        await renderSettings();
        break;
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

// ==================== TELA 0: VISÃO GERAL ====================

function advanceFocusDate(daysDelta) {
  const d = new Date(`${state.focusDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + daysDelta);
  state.focusDate = d.toISOString().slice(0, 10);
  renderDashboardFromCache();
}

async function renderDashboard() {
  state.cache.dashboard = await api('/api/dashboard');
  renderDashboardFromCache();
}

function renderDashboardFromCache() {
  const data = state.cache.dashboard;
  if (!data) return;

  const focus = new Date(`${state.focusDate}T12:00:00Z`);
  const weekStart = new Date(focus);
  weekStart.setUTCDate(focus.getUTCDate() - focus.getUTCDay());

  const monthLabel = `${MONTHS[Number(state.focusDate.slice(5, 7)) - 1]} de ${state.focusDate.slice(0, 4)}`;
  const dayEvents = data.events.filter((ev) => ev.event_date === state.focusDate);

  let daysHtml = '';
  for (let i = 0; i < 7; i++) {
    const cur = new Date(weekStart);
    cur.setUTCDate(weekStart.getUTCDate() + i);
    const id = cur.toISOString().slice(0, 10);
    const hasEv = data.events.some((ev) => ev.event_date === id);
    const isChosen = id === state.focusDate;
    daysHtml += `
      <button type="button" class="day-btn${isChosen ? ' chosen' : ''}" data-focus-day="${id}">
        <span class="day-dow">${DOW_SHORT[i]}</span>
        <span class="day-num">${id.slice(-2)}</span>
        <span class="day-dot" style="opacity:${hasEv ? 1 : 0}"></span>
      </button>
    `;
  }

  const slotsHtml = dayEvents.length
    ? dayEvents
        .map(
          (ev) => `
          <div class="slot">
            <span class="slot-time">${esc(ev.event_time)}</span>
            <span class="slot-title">${esc(ev.title)}</span>
            <span class="slot-place">${esc(ev.location)}</span>
            ${
              canDeleteItem('agenda', ev)
                ? `<button type="button" class="slot-delete" data-dash-delete-event="${ev.id}" title="Excluir evento" aria-label="Excluir evento ${esc(ev.title)}">${trashIconSvg()}</button>`
                : ''
            }
          </div>
        `
        )
        .join('')
    : '<div class="empty-slot">Sem compromissos neste dia.</div>';

  const minutesHtml = data.recentMinutes.length
    ? data.recentMinutes
        .map(
          (m) => `
          <button type="button" class="file-tile" data-open-minute="${m.id}">
            ${iconSvg(5)}
            <span>
              <span class="file-tile-title">${esc(m.title)}</span>
              <small>${fmtDate(m.meeting_date)} • ${esc(m.meeting_type)}</small>
            </span>
          </button>
        `
        )
        .join('')
    : '<div class="empty-slot">Nenhuma ata registrada.</div>';

  const latest = data.latestNotice;
  const noticeHtml = latest
    ? `
      <span class="tag">${esc(latest.author_label || 'Pastor')} • ${fmtDate(latest.notice_date)}</span>
      <h3>${esc(latest.subject)}</h3>
      <p>${esc(latest.message)}</p>
      <small class="notice-audience">Para ${esc(latest.audience)}</small>
    `
    : '<p style="margin-top:18px;color:var(--muted)">Nenhum comunicado publicado ainda.</p>';

  els.view.innerHTML = `
    <div class="board">
      <section class="card week-card">
        <div class="card-head">
          <h2>${esc(monthLabel)}</h2>
          <div class="week-controls">
            <button type="button" class="circle-btn" id="prevWeekBtn" aria-label="Semana anterior">‹</button>
            <button type="button" class="circle-btn" id="nextWeekBtn" aria-label="Próxima semana">›</button>
            <button type="button" class="link-btn" data-jump="1">Agenda →</button>
          </div>
        </div>
        <div class="week-days">${daysHtml}</div>
        <div class="week-slots">${slotsHtml}</div>
      </section>

      <section class="card identity-card">
        <img src="/logo.png" alt="Logo IECVK">
        <div>
          <h2>Uma família<br><em>de amor e fé</em></h2>
          <small>Vila Kennedy • 2027</small>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <h2>Atas de Reuniões</h2>
          <button type="button" class="link-btn" data-jump="5">Ver todas →</button>
        </div>
        <div class="minutes-preview-list">${minutesHtml}</div>
        <button type="button" class="link-btn" data-jump="5">Abrir arquivo →</button>
      </section>

      <div class="quick-stack">
        ${[6, 4, 2, 3]
          .map(
            (idx) => `
            <button type="button" class="quick-tile" data-jump="${idx}">
              ${iconSvg(idx)}
              <span>${esc(SECTIONS[idx].name)}</span>
            </button>
          `
          )
          .join('')}
      </div>

      <section class="card notice-preview">
        <div class="card-head">
          <h2>Comunicados</h2>
          <button type="button" class="link-btn" data-jump="7">Ver todos →</button>
        </div>
        ${noticeHtml}
      </section>
    </div>
  `;

  document.getElementById('prevWeekBtn')?.addEventListener('click', () => advanceFocusDate(-7));
  document.getElementById('nextWeekBtn')?.addEventListener('click', () => advanceFocusDate(7));
  els.view.querySelectorAll('[data-focus-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.focusDate = btn.dataset.focusDay;
      renderDashboardFromCache();
    });
  });
  els.view.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(Number(btn.dataset.jump)));
  });
  els.view.querySelectorAll('[data-open-minute]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = data.recentMinutes.find((x) => x.id === Number(btn.dataset.openMinute));
      if (m) openPdfPreviewModal(m);
    });
  });
  els.view.querySelectorAll('[data-dash-delete-event]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.dashDeleteEvent);
      const ev = data.events.find((x) => x.id === id);
      const label = ev ? `o evento "${ev.title}"` : 'este evento';
      openConfirmModal(`Deseja realmente excluir ${label}?`, async () => {
        await api(`/api/agenda/${id}`, { method: 'DELETE' });
        showToast('Evento excluído.');
        await renderDashboard();
      });
    });
  });
}

// ==================== TELA 1: AGENDA ====================

async function renderAgenda() {
  const all = await api('/api/agenda');
  state.cache.agendaAll = all.items;
  paintAgenda();
}

function paintAgenda() {
  const y = state.calYear;
  const m = state.calMonth;
  const prefix = `${y}-${String(m + 1).padStart(2, '0')}-`;
  const firstDow = new Date(y, m, 1).getDay();
  const totalDays = new Date(y, m + 1, 0).getDate();
  const q = state.search.toLowerCase();

  let calCells = DOW_SHORT.map((d) => `<span class="cal-dow">${d}</span>`).join('');
  calCells += '<span></span>'.repeat(firstDow);

  for (let d = 1; d <= totalDays; d++) {
    const iso = `${prefix}${String(d).padStart(2, '0')}`;
    const count = state.cache.agendaAll.filter((ev) => ev.event_date === iso).length;
    const cls = state.calDay === iso ? 'selected' : count ? 'marked' : '';
    calCells += `
      <button type="button" class="cal-day ${cls}" data-cal-day="${iso}">
        <span>${d}</span>
        ${count ? `<small>• ${count}</small>` : ''}
      </button>
    `;
  }

  const filtered = state.cache.agendaAll.filter((ev) => {
    const matchPeriod = state.calDay ? ev.event_date === state.calDay : ev.event_date.startsWith(prefix);
    const matchQuery = !q || `${ev.title} ${ev.location} ${ev.event_date} ${ev.event_time}`.toLowerCase().includes(q);
    return matchPeriod && matchQuery;
  });

  state.cache.items = filtered;

  els.view.innerHTML = `
    <div class="filter-bar">
      <input id="filterSearch" class="search-pill" type="search" placeholder="Buscar em agenda..." value="${esc(state.search)}">
      ${state.calDay ? `<button type="button" class="btn sm" id="clearDayBtn">Ver mês inteiro (${MONTHS[m]})</button>` : ''}
    </div>

    <section class="card cal-card">
      <div class="card-head">
        <button type="button" class="btn sm" id="prevMonthBtn">‹ Anterior</button>
        <h2>${MONTHS[m]} de ${y}</h2>
        <button type="button" class="btn sm" id="nextMonthBtn">Próximo ›</button>
      </div>
      <div class="cal-grid">${calCells}</div>
    </section>

    <div class="stack-list">
      ${
        filtered.length
          ? filtered
              .map(
                (ev) => `
                <section class="card record-card">
                  <div class="record-main">
                    <span class="tag">${fmtDate(ev.event_date)} • ${esc(ev.event_time)}</span>
                    <h3>${esc(ev.title)}</h3>
                    <p class="record-desc">${esc(ev.location)}</p>
                    ${authorLineHtml(ev)}
                  </div>
                  <div class="record-actions">
                    ${canEditItem('agenda', ev) ? `<button type="button" class="btn sm" data-edit="${ev.id}">Editar</button>` : ''}
                    ${canDeleteItem('agenda', ev) ? deleteBtnHtml(ev.id) : ''}
                  </div>
                </section>
              `
              )
              .join('')
          : '<section class="card empty-card">Nenhum evento encontrado para esta seleção.</section>'
      }
    </div>
  `;

  bindSearchInput(() => paintAgenda());
  document.getElementById('prevMonthBtn')?.addEventListener('click', () => {
    const dt = new Date(state.calYear, state.calMonth - 1, 1);
    state.calYear = dt.getFullYear();
    state.calMonth = dt.getMonth();
    state.calDay = '';
    paintAgenda();
  });
  document.getElementById('nextMonthBtn')?.addEventListener('click', () => {
    const dt = new Date(state.calYear, state.calMonth + 1, 1);
    state.calYear = dt.getFullYear();
    state.calMonth = dt.getMonth();
    state.calDay = '';
    paintAgenda();
  });
  document.getElementById('clearDayBtn')?.addEventListener('click', () => {
    state.calDay = '';
    paintAgenda();
  });
  els.view.querySelectorAll('[data-cal-day]').forEach((b) => {
    b.addEventListener('click', () => {
      state.calDay = state.calDay === b.dataset.calDay ? '' : b.dataset.calDay;
      paintAgenda();
    });
  });
  bindRecordButtons('agenda', '/api/agenda');
}

// ==================== TELA 2: PEDIDOS DE ARTE ====================

async function renderArtRequests() {
  const params = new URLSearchParams();
  if (state.search) params.set('q', state.search);
  if (state.filterStatus) params.set('status', state.filterStatus);
  const data = await api(`/api/art-requests?${params.toString()}`);
  state.cache.items = data.items;

  els.view.innerHTML = `
    <div class="filter-bar">
      <input id="filterSearch" class="search-pill" type="search" placeholder="Buscar em pedidos de arte..." value="${esc(state.search)}">
      <div class="filter-right">
        <select id="filterStatus" class="select-pill" aria-label="Filtrar por situação">
          <option value="">Todas as situações</option>
          ${state.options.artStatuses
            .map((s) => `<option value="${esc(s)}" ${state.filterStatus === s ? 'selected' : ''}>${esc(s)}</option>`)
            .join('')}
        </select>
      </div>
    </div>

    <div class="stack-list">
      ${
        data.items.length
          ? data.items
              .map((item) => {
                const canEd = canEditItem('art_requests', item);
                const statusClass =
                  item.status === 'Entregue'
                    ? 'status-entregue'
                    : item.status === 'Em produção'
                      ? 'status-producao'
                      : 'status-recebido';
                return `
                  <section class="card record-card">
                    <div class="record-main">
                      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
                        <span class="tag">Prazo: ${fmtDate(item.deadline)} • ${esc(item.ministry)}</span>
                        <span class="tag ${statusClass}">${esc(item.status)}</span>
                      </div>
                      <h3>${esc(item.title)}</h3>
                      <p class="record-desc">${esc(item.briefing)}</p>
                      <p class="record-meta">Formato: ${esc(item.format)} • Responsável: ${esc(item.assignee)}</p>
                      ${authorLineHtml(item)}
                    </div>
                    <div class="record-actions">
                      ${
                        canEd
                          ? `<select class="status-select" data-quick-status="${item.id}" aria-label="Alterar situação">
                              ${state.options.artStatuses
                                .map((st) => `<option value="${esc(st)}" ${item.status === st ? 'selected' : ''}>${esc(st)}</option>`)
                                .join('')}
                            </select>
                            <button type="button" class="btn sm" data-edit="${item.id}">Editar</button>`
                          : ''
                      }
                      ${canDeleteItem('art_requests', item) ? deleteBtnHtml(item.id) : ''}
                    </div>
                  </section>
                `;
              })
              .join('')
          : '<section class="card empty-card">Nenhum pedido de arte encontrado.</section>'
      }
    </div>
  `;

  bindSearchInput(() => renderArtRequests());
  document.getElementById('filterStatus')?.addEventListener('change', (e) => {
    state.filterStatus = e.target.value;
    renderArtRequests();
  });
  els.view.querySelectorAll('[data-quick-status]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await api(`/api/art-requests/${sel.dataset.quickStatus}`, {
          method: 'PATCH',
          body: { status: sel.value }
        });
        showToast(`Situação atualizada para "${sel.value}".`);
        await renderArtRequests();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
  bindRecordButtons('art_requests', '/api/art-requests');
}

// ==================== TELA 3: PLANEJAMENTO SEMESTRAL ====================

async function renderPlans() {
  const params = new URLSearchParams();
  if (state.search) params.set('q', state.search);
  if (state.filterPeriod) params.set('period', state.filterPeriod);
  const data = await api(`/api/plans?${params.toString()}`);
  state.cache.items = data.items;

  els.view.innerHTML = `
    <div class="filter-bar">
      <input id="filterSearch" class="search-pill" type="search" placeholder="Buscar em planejamento semestral..." value="${esc(state.search)}">
      <div class="filter-right">
        <select id="filterPeriod" class="select-pill" aria-label="Filtrar por período">
          <option value="">Todos os períodos</option>
          ${state.options.planPeriods
            .map((p) => `<option value="${esc(p)}" ${state.filterPeriod === p ? 'selected' : ''}>${esc(p)}</option>`)
            .join('')}
        </select>
      </div>
    </div>

    <div class="stack-list">
      ${
        data.items.length
          ? data.items
              .map(
                (item) => `
                <section class="card record-card">
                  <div class="record-main">
                    <span class="tag">${esc(item.period)} • ${esc(item.team)}</span>
                    <h3>${esc(item.project)}</h3>
                    <p class="record-desc">${esc(item.objective)}</p>
                    ${authorLineHtml(item)}
                  </div>
                  <div class="record-actions">
                    ${canEditItem('plans', item) ? `<button type="button" class="btn sm" data-edit="${item.id}">Editar</button>` : ''}
                    ${canDeleteItem('plans', item) ? deleteBtnHtml(item.id) : ''}
                  </div>
                </section>
              `
              )
              .join('')
          : '<section class="card empty-card">Nenhum planejamento encontrado.</section>'
      }
    </div>
  `;

  bindSearchInput(() => renderPlans());
  document.getElementById('filterPeriod')?.addEventListener('change', (e) => {
    state.filterPeriod = e.target.value;
    renderPlans();
  });
  bindRecordButtons('plans', '/api/plans');
}

// ==================== TELA 4: ESCALAS ====================

async function renderSchedules() {
  const params = new URLSearchParams();
  if (state.search) params.set('q', state.search);
  const data = await api(`/api/schedules?${params.toString()}`);
  state.cache.items = data.items;

  els.view.innerHTML = `
    <div class="filter-bar">
      <input id="filterSearch" class="search-pill" type="search" placeholder="Buscar em escalas..." value="${esc(state.search)}">
    </div>

    <div class="stack-list">
      ${
        data.items.length
          ? data.items
              .map(
                (item) => `
                <section class="card record-card">
                  <div class="record-main">
                    <span class="tag">${fmtDate(item.schedule_date)} • ${esc(item.schedule_time)}</span>
                    <h3>${esc(item.team)}</h3>
                    <p class="record-desc">Escalados: ${esc(item.members)}</p>
                    ${authorLineHtml(item)}
                  </div>
                  <div class="record-actions">
                    ${canEditItem('schedules', item) ? `<button type="button" class="btn sm" data-edit="${item.id}">Editar</button>` : ''}
                    ${canDeleteItem('schedules', item) ? deleteBtnHtml(item.id) : ''}
                  </div>
                </section>
              `
              )
              .join('')
          : '<section class="card empty-card">Nenhuma escala cadastrada.</section>'
      }
    </div>
  `;

  bindSearchInput(() => renderSchedules());
  bindRecordButtons('schedules', '/api/schedules');
}

// ==================== TELA 5: ATAS DE REUNIÕES ====================

async function renderMinutes() {
  const params = new URLSearchParams();
  if (state.search) params.set('q', state.search);
  if (state.filterYear) params.set('year', state.filterYear);
  const data = await api(`/api/minutes?${params.toString()}`);
  state.cache.items = data.items;
  state.cache.years = data.years;

  els.view.innerHTML = `
    <div class="filter-bar">
      <input id="filterSearch" class="search-pill" type="search" placeholder="Buscar em atas de reuniões..." value="${esc(state.search)}">
      <div class="filter-right">
        <select id="filterYear" class="select-pill" aria-label="Filtrar por ano">
          <option value="all" ${state.filterYear === 'all' ? 'selected' : ''}>Todos os anos</option>
          ${data.years
            .map((y) => `<option value="${esc(y)}" ${state.filterYear === y ? 'selected' : ''}>${esc(y)}</option>`)
            .join('')}
        </select>
      </div>
    </div>

    <div class="stack-list">
      ${
        data.items.length
          ? data.items
              .map(
                (m) => `
                <section class="card record-card">
                  <div class="record-main">
                    <span class="tag">${fmtDate(m.meeting_date)} • ${esc(m.meeting_type)}</span>
                    <h3>${esc(m.title)}</h3>
                    <p class="record-desc">${esc(m.agenda)}</p>
                    ${authorLineHtml(m)}
                  </div>
                  <div class="record-actions">
                    <button type="button" class="btn sm" data-preview-pdf="${m.id}">Abrir PDF →</button>
                    ${canEditItem('minutes', m) ? `<button type="button" class="btn sm ghost" data-edit="${m.id}">Editar</button>` : ''}
                    ${canDeleteItem('minutes', m) ? deleteBtnHtml(m.id) : ''}
                  </div>
                </section>
              `
              )
              .join('')
          : '<section class="card empty-card">Nenhuma ata encontrada para esta seleção.</section>'
      }
    </div>
  `;

  bindSearchInput(() => renderMinutes());
  document.getElementById('filterYear')?.addEventListener('change', (e) => {
    state.filterYear = e.target.value;
    renderMinutes();
  });
  els.view.querySelectorAll('[data-preview-pdf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = state.cache.items.find((x) => x.id === Number(btn.dataset.previewPdf));
      if (m) openPdfPreviewModal(m);
    });
  });
  bindRecordButtons('minutes', '/api/minutes');
}

function openPdfPreviewModal(minute) {
  const hasFile = Boolean(minute.file_id);
  const fileUrl = hasFile ? `/api/files/${encodeURIComponent(minute.file_id)}` : '';
  els.modalBox.className = `modal${hasFile ? ' modal-wide' : ''}`;
  els.modalBox.innerHTML = `
    <div class="modal-head">
      <div>
        <span class="tag">${fmtDate(minute.meeting_date)} • ${esc(minute.meeting_type)}</span>
        <h2 style="margin-top:10px">${esc(minute.title)}</h2>
      </div>
      <button type="button" class="btn sm" id="closeModalBtn">Fechar</button>
    </div>
    <p class="record-desc"><strong>Pauta:</strong> ${esc(minute.agenda)}</p>
    ${
      hasFile
        ? `<iframe class="pdf-frame" src="${fileUrl}" title="${esc(minute.title)}"></iframe>
           <div class="modal-actions">
             <a class="btn sm" href="${fileUrl}" target="_blank" rel="noopener">Abrir em nova aba ↗</a>
             <a class="btn sm primary" href="${fileUrl}?download=1">Baixar PDF</a>
           </div>`
        : '<p style="margin-top:16px;color:var(--muted)">Esta ata ainda não possui arquivo PDF anexado.</p>'
    }
  `;
  document.getElementById('closeModalBtn')?.addEventListener('click', () => els.modalBox.close());
  els.modalBox.showModal();
}

// ==================== TELA 6: DIRETORIA DA IGREJA ====================

async function renderDirectory() {
  const params = new URLSearchParams();
  if (state.search) params.set('q', state.search);
  if (state.filterYear) params.set('year', state.filterYear);
  if (state.filterGroup) params.set('group', state.filterGroup);

  const data = await api(`/api/directory?${params.toString()}`);
  state.cache.items = data.items;
  state.cache.years = data.years;

  els.view.innerHTML = `
    <div class="filter-bar">
      <input id="filterSearch" class="search-pill" type="search" placeholder="Buscar por nome ou cargo..." value="${esc(state.search)}">
      <div class="filter-right">
        <select id="filterYear" class="select-pill" aria-label="Filtrar por ano">
          <option value="all" ${state.filterYear === 'all' ? 'selected' : ''}>Todos os anos</option>
          ${data.years
            .map((y) => `<option value="${esc(y)}" ${state.filterYear === y ? 'selected' : ''}>${esc(y)}</option>`)
            .join('')}
        </select>
      </div>
    </div>

    ${
      data.items.length
        ? `<div class="people-grid">
            ${data.items
              .map(
                (p) => {
                  const canEdItem = canEditItem('directory', p);
                  const canDelItem = canDeleteItem('directory', p);
                  return `
                <section class="card person-card">
                  ${
                    p.photo_file_id
                      ? `<img class="person-photo" src="/api/files/${encodeURIComponent(p.photo_file_id)}" alt="Foto de ${esc(p.name)}">`
                      : `<div class="person-photo">${esc(initials(p.name))}</div>`
                  }
                  <h3>${esc(p.name)}</h3>
                  ${
                    p.group_name
                      ? `<p class="person-role">${esc(p.role_title)}</p>
                         <span class="dark-pill-tag">${esc(p.group_name)}</span>`
                      : `<span class="dark-pill-tag" style="margin-top:12px">${esc(p.role_title)}</span>`
                  }
                  ${authorLineHtml(p)}
                  ${
                    canEdItem || canDelItem
                      ? `<div class="person-actions">
                          ${canEdItem ? `<button type="button" class="btn sm ghost" data-edit="${p.id}">Editar</button>` : ''}
                          ${canDelItem ? deleteBtnHtml(p.id) : ''}
                        </div>`
                      : ''
                  }
                </section>
              `;
                }
              )
              .join('')}
          </div>`
        : '<section class="card empty-card">Nenhuma pessoa encontrada para esta seleção.</section>'
    }
  `;

  bindSearchInput(() => renderDirectory());
  document.getElementById('filterGroup')?.addEventListener('change', (e) => {
    state.filterGroup = e.target.value;
    renderDirectory();
  });
  document.getElementById('filterYear')?.addEventListener('change', (e) => {
    state.filterYear = e.target.value;
    renderDirectory();
  });
  bindRecordButtons('directory', '/api/directory');
}

// ==================== TELA 7: COMUNICADOS ====================

async function renderNotices() {
  const params = new URLSearchParams();
  if (state.search) params.set('q', state.search);
  const data = await api(`/api/notices?${params.toString()}`);
  state.cache.items = data.items;

  els.view.innerHTML = `
    <div class="filter-bar">
      <input id="filterSearch" class="search-pill" type="search" placeholder="Buscar em comunicados..." value="${esc(state.search)}">
    </div>

    <div class="stack-list">
      ${
        data.items.length
          ? data.items
              .map(
                (n) => {
                  const canEdItem = canEditItem('notices', n);
                  const canDelItem = canDeleteItem('notices', n);
                  return `
                <section class="card notice-card">
                  <div class="notice-card-top">
                    <span class="tag">${esc(n.author_label || 'Pastor')} • ${fmtDate(n.notice_date)}</span>
                    ${
                      canEdItem || canDelItem
                        ? `<div class="record-actions">
                            ${canEdItem ? `<button type="button" class="btn sm ghost" data-edit="${n.id}">Editar</button>` : ''}
                            ${canDelItem ? deleteBtnHtml(n.id) : ''}
                          </div>`
                        : ''
                    }
                  </div>
                  <div class="record-main">
                    <h3>${esc(n.subject)}</h3>
                    <p class="record-desc">${esc(n.message)}</p>
                    <p class="record-meta">Para ${esc(n.audience)}</p>
                    ${authorLineHtml(n)}
                  </div>
                </section>
              `;
                }
              )
              .join('')
          : '<section class="card empty-card">Nenhum comunicado disponível.</section>'
      }
    </div>
  `;

  bindSearchInput(() => renderNotices());
  bindRecordButtons('notices', '/api/notices');
}

// ==================== TELA 8: CONFIGURAÇÕES ====================

async function renderSettings() {
  const canManageUsers = can('users', 'read');
  if (canManageUsers) {
    const data = await api('/api/users');
    state.cache.users = data.items;
  }

  const isLarge = document.body.classList.contains('large');
  const isContrast = document.body.classList.contains('contrast');

  const permRows = [
    ['Agenda', 'agenda'],
    ['Pedidos de arte', 'art_requests'],
    ['Planejamento semestral', 'plans'],
    ['Escalas', 'schedules'],
    ['Atas de Reuniões', 'minutes'],
    ['Diretoria da Igreja', 'directory'],
    ['Comunicados', 'notices'],
    ['Gestão de Usuários', 'users']
  ]
    .map(([label, key]) => {
      const p = state.user.permissions[key] || {};
      const mark = (v) => (v ? '<span class="perm-ok">Sim</span>' : '<span class="perm-no">—</span>');
      const ownOrAll = (flag) =>
        state.user.role === 'pastor' && flag
          ? '<span class="perm-ok">Todos (Admin)</span>'
          : p.create && key !== 'users'
            ? '<span class="perm-own">Apenas próprios</span>'
            : '<span class="perm-no">—</span>';
      return `<tr><td class="perm-section">${esc(label)}</td><td data-label="Consultar">${mark(p.read)}</td><td data-label="Criar">${mark(p.create)}</td><td data-label="Editar">${ownOrAll(p.update)}</td><td data-label="Excluir">${ownOrAll(p.delete)}</td></tr>`;
    })
    .join('');

  const usersSection = canManageUsers
    ? `
      <section class="card">
        <div class="card-head" style="margin-bottom:16px">
          <div>
            <h2>Gestão de Usuários e Perfis</h2>
            <p class="page-subtitle">Apenas o perfil Administrador Geral pode criar contas e definir permissões.</p>
          </div>
          <button type="button" class="btn primary sm" id="newUserBtn">+ Novo usuário</button>
        </div>
        <div class="stack-list">
          ${state.cache.users
            .map(
              (u) => `
              <div class="toggle-row user-row">
                <div class="row-info">
                  <strong>${esc(u.name)} ${u.id === state.user.id ? '<span class="tag" style="margin-left:6px;padding:2px 9px">Você</span>' : ''}</strong>
                  <small>${esc(u.email)} • ${esc(u.roleLabel)} • ${u.active ? 'Ativo' : 'Desativado'}</small>
                </div>
                <div class="record-actions">
                  <button type="button" class="btn sm" data-edit-user="${u.id}">Editar</button>
                  ${
                    u.id !== state.user.id
                      ? `<button type="button" class="btn sm danger-outline" data-delete-user="${u.id}">Excluir</button>`
                      : ''
                  }
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </section>
    `
    : '';

  els.view.innerHTML = `
    <div class="settings-grid">
      <section class="card">
        <div class="card-head">
          <h2>Acessibilidade</h2>
        </div>
        <div class="toggle-row">
          <div class="row-info">
            <strong>Ampliar interface</strong>
            <small>Aumenta o tamanho geral de textos e controles.</small>
          </div>
          <input type="checkbox" class="switch" id="toggleLarge" ${isLarge ? 'checked' : ''} aria-label="Ampliar interface">
        </div>
        <div class="toggle-row">
          <div class="row-info">
            <strong>Aumentar contraste</strong>
            <small>Fundo sólido e bordas de alto contraste para melhor leitura.</small>
          </div>
          <input type="checkbox" class="switch" id="toggleContrast" ${isContrast ? 'checked' : ''} aria-label="Aumentar contraste">
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <h2>Minha Conta</h2>
          <span class="tag">${esc(state.user.roleLabel)}</span>
        </div>
        <p class="page-subtitle account-email">${esc(state.user.name)} • ${esc(state.user.email)}</p>
        <form id="changePasswordForm" class="settings-form">
          <div class="form-grid-2">
            <label>
              Senha atual
              <input class="settings-input" name="currentPassword" type="password" required>
            </label>
            <label>
              Nova senha (mín. 6)
              <input class="settings-input" name="newPassword" type="password" minlength="6" required>
            </label>
          </div>
          <button type="submit" class="btn sm primary" style="margin-top:12px">Atualizar senha</button>
        </form>
      </section>
    </div>

    <section class="card" style="margin-bottom:18px">
      <div class="card-head">
        <h2>Permissões do seu perfil (${esc(state.user.roleLabel)})</h2>
      </div>
      <div class="table-wrap">
        <table class="perm-table">
          <thead>
            <tr><th>Seção</th><th>Consultar</th><th>Criar</th><th>Editar</th><th>Excluir</th></tr>
          </thead>
          <tbody>${permRows}</tbody>
        </table>
      </div>
    </section>

    ${usersSection}
  `;

  document.getElementById('toggleLarge')?.addEventListener('change', (e) => {
    document.body.classList.toggle('large', e.target.checked);
    localStorage.setItem('iecvk_large', e.target.checked ? '1' : '0');
  });

  document.getElementById('toggleContrast')?.addEventListener('change', (e) => {
    document.body.classList.toggle('contrast', e.target.checked);
    localStorage.setItem('iecvk_contrast', e.target.checked ? '1' : '0');
  });

  document.getElementById('changePasswordForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: fd.get('currentPassword'),
          newPassword: fd.get('newPassword')
        }
      });
      e.target.reset();
      showToast('Senha atualizada com sucesso!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('newUserBtn')?.addEventListener('click', () => openUserModal(null));
  els.view.querySelectorAll('[data-edit-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const u = state.cache.users.find((x) => x.id === Number(btn.dataset.editUser));
      if (u) openUserModal(u);
    });
  });
  els.view.querySelectorAll('[data-delete-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const u = state.cache.users.find((x) => x.id === Number(btn.dataset.deleteUser));
      if (u) {
        openConfirmModal(`Excluir o usuário "${u.name}"?`, async () => {
          await api(`/api/users/${u.id}`, { method: 'DELETE' });
          showToast('Usuário removido.');
          await renderSettings();
        });
      }
    });
  });
}

// ==================== HELPERS DE BUSCA & BOTÕES ====================

let searchTimer = null;
function bindSearchInput(callback) {
  const input = document.getElementById('filterSearch');
  if (!input) return;
  input.addEventListener('input', () => {
    state.search = input.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      callback();
      const restored = document.getElementById('filterSearch');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(restored.value.length, restored.value.length);
      }
    }, 180);
  });
}

function bindRecordButtons(resource, endpoint) {
  els.view.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.edit);
      const item = state.cache.items.find((x) => x.id === id);
      if (item) openFormModal(item);
    });
  });

  els.view.querySelectorAll('[data-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.delete);
      openConfirmModal('Deseja realmente excluir este registro? Esta ação não pode ser desfeita.', async () => {
        await api(`${endpoint}/${id}`, { method: 'DELETE' });
        showToast('Registro excluído.');
        await loadAndRenderView();
      });
    });
  });
}

// ==================== MODAIS DE CADASTRO / EDIÇÃO ====================

function openConfirmModal(message, onConfirm) {
  els.modalBox.className = 'modal';
  els.modalBox.innerHTML = `
    <div class="modal-head">
      <h2>Confirmar ação</h2>
      <button type="button" class="btn sm" id="cancelConfirmBtn">Fechar</button>
    </div>
    <p class="record-desc">${esc(message)}</p>
    <div class="modal-actions">
      <button type="button" class="btn sm" id="cancelConfirmBtn2">Cancelar</button>
      <button type="button" class="btn sm primary" id="okConfirmBtn">Confirmar</button>
    </div>
  `;
  const close = () => els.modalBox.close();
  document.getElementById('cancelConfirmBtn').onclick = close;
  document.getElementById('cancelConfirmBtn2').onclick = close;
  document.getElementById('okConfirmBtn').onclick = async () => {
    try {
      await onConfirm();
      close();
    } catch (err) {
      showToast(err.message, true);
    }
  };
  els.modalBox.showModal();
}

function optHtml(list, selected) {
  return list
    .map((v) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(v)}</option>`)
    .join('');
}

function openFormModal(existingItem) {
  const sec = SECTIONS[state.page];
  const isEdit = Boolean(existingItem);
  const title = isEdit ? `Editar • ${sec.name}` : sec.action;
  let fieldsHtml = '';
  let endpoint = '';
  let isMultipart = false;

  if (state.page === 1) {
    endpoint = '/api/agenda';
    fieldsHtml = `
      <label>Evento
        <input name="title" type="text" value="${esc(existingItem?.title || '')}" required>
      </label>
      <div class="form-grid-2">
        <label>Data
          <input name="event_date" type="date" value="${esc(existingItem?.event_date || state.calDay || state.focusDate)}" required>
        </label>
        <label>Hora
          <input name="event_time" type="time" value="${esc(existingItem?.event_time || '19:00')}" required>
        </label>
      </div>
      <label>Local
        <input name="location" type="text" value="${esc(existingItem?.location || 'Templo')}" required>
      </label>
    `;
  } else if (state.page === 2) {
    endpoint = '/api/art-requests';
    fieldsHtml = `
      <label>Evento ou arte
        <input name="title" type="text" value="${esc(existingItem?.title || '')}" required>
      </label>
      <div class="form-grid-2">
        <label>Prazo
          <input name="deadline" type="date" value="${esc(existingItem?.deadline || state.focusDate)}" required>
        </label>
        <label>Ministério
          <input name="ministry" type="text" value="${esc(existingItem?.ministry || '')}" required>
        </label>
      </div>
      <div class="form-grid-2">
        <label>Formato
          <select name="format">${optHtml(state.options.artFormats, existingItem?.format || 'Feed')}</select>
        </label>
        <label>Situação
          <select name="status">${optHtml(state.options.artStatuses, existingItem?.status || 'Recebido')}</select>
        </label>
      </div>
      <label>Responsável
        <input name="assignee" type="text" value="${esc(existingItem?.assignee || 'Comunicação')}" required>
      </label>
      <label>Briefing
        <textarea name="briefing" required>${esc(existingItem?.briefing || '')}</textarea>
      </label>
    `;
  } else if (state.page === 3) {
    endpoint = '/api/plans';
    fieldsHtml = `
      <label>Projeto
        <input name="project" type="text" value="${esc(existingItem?.project || '')}" required>
      </label>
      <div class="form-grid-2">
        <label>Período
          <select name="period">${optHtml(state.options.planPeriods, existingItem?.period || '1º semestre')}</select>
        </label>
        <label>Equipe
          <input name="team" type="text" value="${esc(existingItem?.team || '')}" required>
        </label>
      </div>
      <label>Objetivo
        <textarea name="objective" required>${esc(existingItem?.objective || '')}</textarea>
      </label>
    `;
  } else if (state.page === 4) {
    endpoint = '/api/schedules';
    fieldsHtml = `
      <label>Equipe
        <input name="team" type="text" value="${esc(existingItem?.team || '')}" required>
      </label>
      <div class="form-grid-2">
        <label>Data
          <input name="schedule_date" type="date" value="${esc(existingItem?.schedule_date || state.focusDate)}" required>
        </label>
        <label>Hora
          <input name="schedule_time" type="time" value="${esc(existingItem?.schedule_time || '18:00')}" required>
        </label>
      </div>
      <label>Escalados
        <input name="members" type="text" value="${esc(existingItem?.members || '')}" placeholder="Ex.: Ana, Carlos e Lucas" required>
      </label>
    `;
  } else if (state.page === 5) {
    endpoint = '/api/minutes';
    isMultipart = true;
    fieldsHtml = `
      <label>Número e título
        <input name="title" type="text" value="${esc(existingItem?.title || '')}" placeholder="Ex.: Ata 003 • Reunião de membros" required>
      </label>
      <div class="form-grid-2">
        <label>Data
          <input name="meeting_date" type="date" value="${esc(existingItem?.meeting_date || state.focusDate)}" required>
        </label>
        <label>Tipo
          <select name="meeting_type">${optHtml(state.options.minuteTypes, existingItem?.meeting_type || 'Ordinária')}</select>
        </label>
      </div>
      <label>Pauta / Resumo
        <textarea name="agenda" required>${esc(existingItem?.agenda || '')}</textarea>
      </label>
      <label>Ata em PDF ${isEdit ? '(opcional — substitui o PDF atual)' : '(armazenamento privado, até 15 MB)'}
        <input name="pdf" type="file" accept="application/pdf" ${isEdit ? '' : 'required'}>
      </label>
    `;
  } else if (state.page === 6) {
    endpoint = '/api/directory';
    isMultipart = true;
    fieldsHtml = `
      <label>Nome completo
        <input name="name" type="text" value="${esc(existingItem?.name || '')}" placeholder="Ex.: Carlos Lima" required>
      </label>
      <div class="form-grid-2">
        <label>Cargo ou função
          <input name="role_title" type="text" value="${esc(existingItem?.role_title || '')}" placeholder="Ex.: Presidente, Tesoureiro, Louvor..." required>
        </label>
        <label>Ano da gestão
          <input name="year" type="number" min="1900" max="2100" value="${esc(existingItem?.year || (state.filterYear === 'all' ? '2027' : state.filterYear))}" required>
        </label>
      </div>
      <label>Foto (opcional • JPG, PNG ou WebP até 5 MB)
        <input name="photo" type="file" accept="image/jpeg,image/png,image/webp">
      </label>
    `;
  } else if (state.page === 7) {
    endpoint = '/api/notices';
    fieldsHtml = `
      <label>Assunto
        <input name="subject" type="text" value="${esc(existingItem?.subject || '')}" required>
      </label>
      <div class="form-grid-2">
        <label>Data
          <input name="notice_date" type="date" value="${esc(existingItem?.notice_date || state.focusDate)}" required>
        </label>
        <label>Destinatários
          <select name="audience">${optHtml(state.options.noticeAudiences, existingItem?.audience || 'Liderança e Diretoria Geral')}</select>
        </label>
      </div>
      <label>Mensagem
        <textarea name="message" required>${esc(existingItem?.message || '')}</textarea>
      </label>
    `;
  }

  const showModalDelete = isEdit && canDeleteItem(sec.resource, existingItem);

  els.modalBox.className = 'modal';
  els.modalBox.innerHTML = `
    <div class="modal-head">
      <h2>${esc(title)}</h2>
      <button type="button" class="btn sm" id="closeFormBtn">Fechar</button>
    </div>
    <div id="modalFormErr" class="form-error hidden"></div>
    <form id="dynamicModalForm">
      ${fieldsHtml}
      <div class="modal-actions">
        ${showModalDelete ? `<button type="button" class="btn sm danger-outline modal-delete-btn" id="modalDeleteBtn">${trashIconSvg()}<span>Excluir</span></button>` : ''}
        <button type="button" class="btn sm" id="cancelFormBtn">Cancelar</button>
        <button type="submit" class="btn sm primary">${state.page === 7 && !isEdit ? 'Publicar comunicado' : 'Salvar'}</button>
      </div>
    </form>
  `;

  const close = () => els.modalBox.close();
  document.getElementById('closeFormBtn').onclick = close;
  document.getElementById('cancelFormBtn').onclick = close;
  document.getElementById('modalDeleteBtn')?.addEventListener('click', () => {
    close();
    openConfirmModal('Deseja realmente excluir este registro? Esta ação não pode ser desfeita.', async () => {
      await api(`${endpoint}/${existingItem.id}`, { method: 'DELETE' });
      showToast('Registro excluído.');
      await loadAndRenderView();
    });
  });

  document.getElementById('dynamicModalForm').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('modalFormErr');
    errEl.classList.add('hidden');
    const fd = new FormData(e.target);

    try {
      const targetUrl = isEdit ? `${endpoint}/${existingItem.id}` : endpoint;
      const method = isEdit ? 'PUT' : 'POST';

      if (isMultipart) {
        await api(targetUrl, { method, body: fd });
      } else {
        const body = Object.fromEntries(fd.entries());
        await api(targetUrl, { method, body });
      }

      if (state.page === 1) {
        const dtStr = fd.get('event_date');
        if (dtStr) {
          state.calYear = Number(dtStr.slice(0, 4));
          state.calMonth = Number(dtStr.slice(5, 7)) - 1;
        }
      }
      if (state.page === 5) {
        const dtStr = fd.get('meeting_date');
        if (dtStr) state.filterYear = dtStr.slice(0, 4);
      }
      if (state.page === 6) {
        const yr = fd.get('year');
        if (yr) state.filterYear = String(yr);
      }

      close();
      showToast(isEdit ? 'Alterações salvas!' : 'Registro criado com sucesso!');
      await loadAndRenderView();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  };

  els.modalBox.showModal();
}

function openUserModal(existing) {
  const isEdit = Boolean(existing);
  const roleKeys = Object.keys(state.roles).length ? Object.keys(state.roles) : ['pastor', 'diretoria', 'lideranca', 'comunicacao'];

  els.modalBox.className = 'modal';
  els.modalBox.innerHTML = `
    <div class="modal-head">
      <h2>${isEdit ? 'Editar usuário' : 'Novo usuário'}</h2>
      <button type="button" class="btn sm" id="closeUserModal">Fechar</button>
    </div>
    <div id="userFormErr" class="form-error hidden"></div>
    <form id="userForm">
      <label>Nome
        <input name="name" type="text" value="${esc(existing?.name || '')}" required>
      </label>
      ${
        isEdit
          ? `<label>E-mail (não editável)
              <input type="email" value="${esc(existing.email)}" disabled>
            </label>`
          : `<label>E-mail
              <input name="email" type="email" required placeholder="nome@iecvk.org.br">
            </label>`
      }
      <div class="form-grid-2">
        <label>Perfil de acesso
          <select name="role">
            ${roleKeys
              .map(
                (rk) =>
                  `<option value="${esc(rk)}" ${(existing?.role || 'lideranca') === rk ? 'selected' : ''}>${esc(state.roles[rk]?.label || rk)}</option>`
              )
              .join('')}
          </select>
        </label>
        <label>${isEdit ? 'Nova senha (opcional)' : 'Senha (mín. 6)'}
          <input name="password" type="password" ${isEdit ? '' : 'required minlength="6"'}>
        </label>
      </div>
      ${
        isEdit && existing.id !== state.user.id
          ? `<label style="display:flex;align-items:center;gap:10px;margin-top:8px">
              <input name="active" type="checkbox" class="switch" ${existing.active ? 'checked' : ''} style="width:20px;margin:0">
              <span>Conta ativa</span>
            </label>`
          : ''
      }
      <div class="modal-actions">
        <button type="button" class="btn sm" id="cancelUserModal">Cancelar</button>
        <button type="submit" class="btn sm primary">Salvar</button>
      </div>
    </form>
  `;

  const close = () => els.modalBox.close();
  document.getElementById('closeUserModal').onclick = close;
  document.getElementById('cancelUserModal').onclick = close;

  document.getElementById('userForm').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('userFormErr');
    errEl.classList.add('hidden');
    const fd = new FormData(e.target);
    const payload = {
      name: fd.get('name'),
      role: fd.get('role')
    };
    if (!isEdit) payload.email = fd.get('email');
    if (fd.get('password')) payload.password = fd.get('password');
    if (isEdit && existing.id !== state.user.id) {
      payload.active = e.target.elements.active.checked;
    }

    try {
      if (isEdit) {
        await api(`/api/users/${existing.id}`, { method: 'PUT', body: payload });
      } else {
        await api('/api/users', { method: 'POST', body: payload });
      }
      close();
      showToast(isEdit ? 'Usuário atualizado!' : 'Usuário criado!');
      await renderSettings();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  };

  els.modalBox.showModal();
}

// ==================== EVENTOS GLOBAIS ====================

function findSectionByQuery(query) {
  const norm = (s) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  const target = norm(query);
  if (!target) return;
  const idx = SECTIONS.findIndex((s) => norm(s.name).includes(target));
  if (idx >= 0) {
    navigate(idx);
  } else {
    showToast(`Seção "${query}" não encontrada.`, true);
  }
}

function initGlobalListeners() {
  els.pagesList.innerHTML = SECTIONS.map((s) => `<option value="${esc(s.name)}"></option>`).join('');

  els.brandHomeBtn.addEventListener('click', () => navigate(0));
  els.noticesQuickBtn.addEventListener('click', () => navigate(7));
  els.goSettingsBtn.addEventListener('click', () => navigate(8));

  els.sectionSearch.addEventListener('change', () => {
    if (els.sectionSearch.value.trim()) {
      findSectionByQuery(els.sectionSearch.value);
      els.sectionSearch.value = '';
    }
  });

  els.mobileMenuBtn.addEventListener('click', () => {
    const isOpen = els.menu.classList.toggle('open');
    els.mobileMenuBtn.classList.toggle('open', isOpen);
    els.mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
    els.mobileMenuBtn.textContent = isOpen ? 'Fechar' : 'Menu';
  });

  els.menu.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-nav]');
    if (!btn) return;
    navigate(Number(btn.dataset.nav));
  });

  els.userMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = !els.userDropdown.classList.contains('hidden');
    els.userDropdown.classList.toggle('hidden', isOpen);
    els.userMenuBtn.setAttribute('aria-expanded', String(!isOpen));
  });

  document.addEventListener('click', (e) => {
    if (!els.userDropdown.contains(e.target) && !els.userMenuBtn.contains(e.target)) {
      els.userDropdown.classList.add('hidden');
      els.userMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignora
    }
    state.user = null;
    els.userDropdown.classList.add('hidden');
    renderAuthVisibility();
    showToast('Você saiu do portal.');
  });

  // Alternância entre Entrar e Criar conta pessoal
  function setAuthMode(mode) {
    const isReg = mode === 'register';
    els.tabLogin.classList.toggle('active', !isReg);
    els.tabLogin.setAttribute('aria-selected', String(!isReg));
    els.tabRegister.classList.toggle('active', isReg);
    els.tabRegister.setAttribute('aria-selected', String(isReg));
    els.loginForm.classList.toggle('hidden', isReg);
    els.registerForm.classList.toggle('hidden', !isReg);
    els.loginError.classList.add('hidden');
    els.registerError.classList.add('hidden');
  }

  els.tabLogin.addEventListener('click', () => setAuthMode('login'));
  els.tabRegister.addEventListener('click', () => setAuthMode('register'));

  // Login
  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginError.classList.add('hidden');
    els.loginSubmit.disabled = true;
    els.loginSubmit.textContent = 'Entrando...';

    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: {
          email: els.loginEmail.value.trim(),
          password: els.loginPassword.value
        }
      });
      state.user = data.user;
      if (data.roles) state.roles = data.roles;
      els.loginPassword.value = '';
      renderAuthVisibility();
      await navigate(0);
      showToast(`Bem-vindo(a), ${data.user.name}!`);
    } catch (err) {
      els.loginError.textContent = err.message;
      els.loginError.classList.remove('hidden');
    } finally {
      els.loginSubmit.disabled = false;
      els.loginSubmit.textContent = 'Entrar';
    }
  });

  // Cadastro de conta pessoal
  els.registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.registerError.classList.add('hidden');
    els.registerSubmit.disabled = true;
    els.registerSubmit.textContent = 'Criando conta...';

    try {
      const data = await api('/api/auth/register', {
        method: 'POST',
        body: {
          name: els.registerName.value.trim(),
          email: els.registerEmail.value.trim(),
          password: els.registerPassword.value
        }
      });
      state.user = data.user;
      if (data.roles) state.roles = data.roles;
      els.registerForm.reset();
      setAuthMode('login');
      renderAuthVisibility();
      await navigate(0);
      showToast(`Conta pessoal criada! Bem-vindo(a), ${data.user.name}.`);
    } catch (err) {
      els.registerError.textContent = err.message;
      els.registerError.classList.remove('hidden');
    } finally {
      els.registerSubmit.disabled = false;
      els.registerSubmit.textContent = 'Criar minha conta';
    }
  });
}

loadPreferences();
initGlobalListeners();
checkSession();
