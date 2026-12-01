// GimAPP · versión 0.1 · 3 de noviembre de 2026.
import { approveRequest, addCashEntry, assignClientToTurn, createTeamInvitation, deactivateTeamMember, getCashEntries, getClientAttendance, getClientAssignmentHistory, getGymWorkspace, getPendingRequests, listTeam, rejectRequest, revokeTeamInvitation, saveAttendance, saveGymSchedule, savePublicCatalog, updateGymProfile, updateTeamMember, createSchedulePoll, getSchedulePollsWithResults, closeSchedulePoll } from './data.js?v=20261201-team-plan-capacity-1';
import { calendarViewHtml, bindCalendarSettings, calendarShowsOnlyScheduledDays } from './modulos/vista-calendario.js';

const app = document.querySelector('#app');
const nav = document.querySelector('#main-nav');
const modal = document.querySelector('#modal');
const modalContent = document.querySelector('#modal-content');
const { user } = window.GIMAPP_SESSION;
let membership = window.GIMAPP_SESSION.membership;
const weekDays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
let page = 'inicio', month = new Date(), selectedDate = new Date(), expandedTurnId = null, selectedClientUid = null, state = { gym: null, catalog: { turns: [] }, requests: [], clients: [], cash: [], polls: [], team: { members: [], invitations: [], plan: 'free' }, clientProfile: null };
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const initials = name => name.split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
const person = name => `<span class="person"><span class="avatar">${esc(initials(name))}</span>${esc(name)}</span>`;
function isActiveClient(client) {
  const status = String(client?.status ?? '').trim().toLocaleLowerCase('es-AR');
  return !status || ['active', 'activo', 'enabled', 'habilitado'].includes(status);
}
const teamPermissionLabels = [
  ['viewSchedule', 'Ver horarios'],
  ['viewClients', 'Consultar clientes'],
  ['viewRequests', 'Ver solicitudes'],
  ['approveRequests', 'Aprobar solicitudes'],
  ['takeAttendance', 'Registrar asistencia'],
  ['manageSchedule', 'Modificar horarios'],
  ['manageClients', 'Administrar clientes'],
  ['manageCash', 'Usar Caja'],
  ['manageCatalog', 'Administrar catálogo'],
];
const goldOnlyPermissions = new Set(['approveRequests', 'manageSchedule', 'manageClients', 'manageCatalog']);
function effectivePlan(gym) {
  const expiry = gym?.planExpiresAt?.toDate ? gym.planExpiresAt.toDate().getTime()
    : gym?.planExpiresAt ? new Date(gym.planExpiresAt).getTime() : null;
  if (['pro', 'gold'].includes(gym?.plan) && expiry !== null && expiry <= Date.now()) return 'free';
  return String(gym?.plan || 'free').toLowerCase();
}
function hasPaidPlan(gym) { return ['pro', 'gold'].includes(effectivePlan(gym)); }
function can(permission) {
  if (membership.role === 'owner') return true;
  if (membership.permissions && typeof membership.permissions === 'object') {
    if (goldOnlyPermissions.has(permission) && effectivePlan(state.gym) !== 'gold') return false;
    return membership.permissions[permission] === true;
  }
  if (membership.role === 'complete') return true;
  if (membership.role === 'intermediate') return ['viewSchedule', 'viewClients', 'viewRequests', 'takeAttendance'].includes(permission);
  if (membership.role === 'basic') return permission === 'viewSchedule';
  return false;
}
function canManageGym() { return can('manageSchedule') && can('manageCatalog'); }
function visibleTurns() {
  const turns = state.catalog.turns || [];
  if (membership.role === 'owner' || (!membership.permissions && ['complete', 'intermediate'].includes(membership.role))) return turns;
  const assigned = Array.isArray(membership.assignedTurnIds) ? membership.assignedTurnIds : [];
  return turns.filter(turn => assigned.includes(turn.id));
}
function whatsappEnabled() {
  const plans = [state.gym?.plan, state.gym?.planId, state.gym?.subscriptionPlan, membership?.plan, membership?.planId, membership?.subscriptionPlan];
  return plans.some(value => {
    const plan = String(value || "").trim().toLowerCase().replace(/[^a-z]/g, "");
    return plan.includes("pro") || plan.includes("gold");
  });
}
function clientTurnManagementEnabled() {
  return can('manageClients');
}
function whatsappUrl(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  let national = digits;
  if (national.startsWith("54")) national = national.slice(2);
  if (national.startsWith("9")) national = national.slice(1);
  if (national.startsWith("0")) national = national.slice(1);
  if (national.length === 12) {
    for (const areaLength of [2, 3, 4]) {
      if (national.slice(areaLength, areaLength + 2) === "15") {
        national = national.slice(0, areaLength) + national.slice(areaLength + 2);
        break;
      }
    }
  }
  if (national.length !== 10) return "";
  return "https://wa.me/549" + national;
}
function whatsappButton(phone, label = "WhatsApp") {
  const url = whatsappUrl(phone);
  if (!whatsappEnabled() || !url) return esc(phone || "No registrado");
  return '<a class="client-whatsapp-button" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" aria-label="Abrir WhatsApp para ' + esc(phone) + '">' + esc(label) + '</a>';
}

function toast(message) { const el = document.querySelector('#toast'); el.textContent = message; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2800); }
function getOwnCatalogUrl() {
  const url = new URL('../catalogo/index.html', window.location.href);
  url.searchParams.set('gym', membership.gymId);
  return url.href;
}
async function copyOwnCatalogUrl() {
  const url = getOwnCatalogUrl();
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
    } else {
      const field = document.createElement('textarea');
      field.value = url;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.append(field);
      field.select();
      const copied = document.execCommand('copy');
      field.remove();
      if (!copied) throw new Error('No se pudo copiar al portapapeles.');
    }
    toast(state.catalog.published === true
      ? 'Enlace del catálogo de tu gimnasio copiado.'
      : 'Enlace copiado. Para que esté disponible, publicá el catálogo en Configuración.');
  } catch (error) {
    toast('No se pudo copiar automáticamente. Probá nuevamente desde Chrome.');
  }
}
function heading(title, subtitle, action = '') { return `<div class="page-heading"><div><span class="eyebrow">${esc(state.gym?.name || 'GIMAPP')}</span><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`; }
function table(rows, headers) { return `<div class="table-wrap"><table class="data-table"><thead><tr>${headers.map(item => `<th>${item}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`; }
function openModal(title, body, actions = '') { modalContent.innerHTML = `<div class="modal-inner"><div class="modal-head"><h2>${title}</h2><button class="close" data-close aria-label="Cerrar">×</button></div>${body}<div class="modal-actions">${actions}</div></div>`; modal.showModal(); }
async function load() {
  const workspace = await getGymWorkspace(membership.gymId);
  membership = workspace.membership || membership;
  const gym = workspace.gym;
  const catalog = workspace.catalog;
  state.gym = gym;
  state.catalog = catalog;
  const [requests, cash, team, polls] = await Promise.all([
    (can('viewRequests') || can('approveRequests')) ? getPendingRequests(membership.gymId) : Promise.resolve([]),
    can('manageCash') && hasPaidPlan(gym) ? getCashEntries(membership.gymId) : Promise.resolve([]),
    membership.role === 'owner' ? listTeam(membership.gymId) : Promise.resolve({ members: [], invitations: [], plan: effectivePlan(gym) }),
    can('viewSchedule') ? getSchedulePollsWithResults(membership.gymId).catch(() => []) : Promise.resolve([]),
  ]);
  const clients = Array.isArray(workspace.clients) ? workspace.clients : [];
  state = { ...state, gym, catalog, requests, clients, cash, polls, team };
  document.querySelectorAll('[data-gym-name]').forEach(el => { el.textContent = gym.name; });
  document.querySelectorAll('[data-plan-name]').forEach(el => { el.textContent = effectivePlan(gym) === 'free' ? 'Gratis' : effectivePlan(gym).toUpperCase(); });
  const navRules = {
    solicitudes: can('viewRequests') || can('approveRequests'),
    clientes: can('viewClients') || can('manageClients') || can('takeAttendance'),
    equipo: membership.role === 'owner',
    caja: can('manageCash'),
    planes: membership.role === 'owner',
    configuracion: canManageGym(),
  };
  Object.entries(navRules).forEach(([key, visible]) => {
    const item = nav.querySelector('[data-page="' + key + '"]');
    if (item) item.hidden = !visible;
  });
  const cashNav = nav.querySelector('[data-page="caja"]');
  if (cashNav) cashNav.classList.toggle('locked', canManageGym() && !hasPaidPlan(gym));
  const badge = document.querySelector('#request-badge');
  if (badge) { badge.hidden = requests.length === 0; badge.textContent = requests.length || ''; }
}

function home() {
  const tasks = state.requests.length ? `<section class="card home-tasks"><div class="card-head"><h2>Tareas pendientes</h2><span class="status pending">${state.requests.length} pendientes</span></div>${state.requests.map(item => `<div class="task-item"><span class="task-icon">✳</span><div><b>Solicitud de ${esc(`${item.firstName} ${item.lastName}`)}</b><p>Esperando revisión.</p><a href="#" data-page="solicitudes">Revisar →</a></div></div>`).join('')}</section>` : '';
  return `<div class="page-heading home-page-heading"><div><h1>Inicio</h1></div></div>${tasks}${calendarViewHtml({ month, turns: visibleTurns(), clients: state.clients, dateKey, esc, gymId: membership.gymId, userId: user.uid })}`;
}
function requestTurnSummary(item) {
  const labels = (item.requestedTurnIds || []).map(id => {
    const turn = state.catalog.turns.find(candidate => candidate.id === id);
    if (!turn) return id;
    const enrolled = state.clients.filter(client => isActiveClient(client) && (client.assignedTurnIds || []).includes(id)).length;
    const isFull = enrolled >= Number(turn.capacity);
    const waitingCount = isFull ? state.requests.filter(request => (request.requestedTurnIds || []).includes(id)).length : 0;
    return `${turn.day} ${turn.start}–${turn.end} · ${turn.discipline}${isFull ? ' · LISTA DE ESPERA (' + waitingCount + ')' : ''}`;
  });
  return labels.map(label => `<div>${esc(label)}</div>`).join('') || '<span class="status pending">Sin turno elegido · interesado en nuevos horarios</span>'; 
}
function requestsPage() {
  return `${heading('Solicitudes', 'Revisá las altas, la lista de espera y la demanda de nuevos horarios.')}<section class="card"><div class="card-head"><h2>Solicitudes pendientes</h2><span class="status pending">${state.requests.length} por revisar</span></div>${state.requests.length ? table(state.requests.map(item => {
    const existingClient = state.clients.some(client => client.clientUid === item.clientUid);
    const actions = can('approveRequests')
      ? `<button class="button small soft" data-action="approve-request" data-id="${item.id}">Aprobar</button> <button class="button small" data-action="reject-request" data-id="${item.id}">Rechazar</button>`
      : '<span class="small muted">Solo un usuario con permiso puede resolverla.</span>';
    return `<tr><td>${person(`${item.firstName} ${item.lastName}`)}<div class="small muted">${existingClient ? 'Solicitud de turnos' : 'Solicitud de alta'}</div></td><td>${esc(item.phone)}<div class="small muted">${esc(item.email || '')}</div></td><td>${requestTurnSummary(item)}</td><td>${actions}</td></tr>`;
  }).join(''), ['Cliente', 'Contacto', 'Horarios solicitados', '']) : '<div class="empty"><strong>No hay solicitudes pendientes</strong>Cuando llegue una nueva, aparecerá aquí.</div>'}</section>`;
}
function clientAssignmentHistoryHtml(assignmentHistory) {
  if (!assignmentHistory.length) return '<div class="section-label">Historial de turnos</div><p class="muted small">Todavía no hay movimientos de turnos.</p>';
  const rows = assignmentHistory.slice(0, 50).map(item => {
    const when = item.createdAt && item.createdAt.toDate ? item.createdAt.toDate().toLocaleString('es-AR') : 'Fecha no disponible';
    const action = item.action === 'assigned' ? 'Asignado' : item.action === 'changed' ? 'Cambio de turno' : item.action === 'removed' ? 'Quitado del turno' : item.action === 'attendance' ? (item.status === 'present' ? 'Asistencia: presente' : 'Asistencia: ausente') : item.action;
    const detail = item.fromTurnLabel ? item.fromTurnLabel + ' → ' + (item.turnLabel || '') : item.turnLabel || item.date || '';
    return '<article class="client-movement"><b>' + esc(action) + '</b><small>' + esc(when) + '</small><p>' + esc(detail) + '</p></article>';
  }).join('');
  return '<div class="section-label">Historial de turnos</div><div class="client-movement-history">' + rows + '</div>';
}
function clientProfileHtml(client, records, assignmentHistory = []) {
  const fullName = `${client.firstName || ''} ${client.lastName || ''}`.trim();
  const configuredTurns = Array.isArray(state.gym?.scheduleTurns) ? state.gym.scheduleTurns : state.catalog.turns;
  const assignedIds = Array.isArray(client.assignedTurnIds) ? client.assignedTurnIds : [];
  const availableTurns = configuredTurns.filter(turn => turn && turn.id && !assignedIds.includes(turn.id));
  const assignedTurns = assignedIds
    .map(id => configuredTurns.find(turn => turn.id === id) || { id, day: 'Turno anterior', start: '', end: '', discipline: 'No figura en la programación actual' });
  const present = records.filter(item => item.status === 'present').length;
  const absent = records.filter(item => item.status === 'absent').length;
  const attendanceRate = records.length ? Math.round(present / records.length * 100) : null;
  const joined = client.joinedAt?.toDate
    ? client.joinedAt.toDate().toLocaleDateString('es-AR')
    : 'No registrado';
  const birthDate = client.birthDate?.toDate
    ? client.birthDate.toDate().toLocaleDateString('es-AR')
    : 'No registrado';
  const turnLabels = assignedTurns.map(turn => `${turn.day} · ${turn.start}–${turn.end} · ${turn.discipline}`);
  const history = records.slice(0, 30).map(item => {
    const turn = state.catalog.turns.find(candidate => candidate.id === item.turnId);
    const turnLabel = turn ? `${turn.day} · ${turn.start}–${turn.end} · ${turn.discipline}` : (item.turnId || 'Turno no disponible');
    return `<tr><td>${esc(item.date || '—')}</td><td>${esc(turnLabel)}</td><td><span class="status ${item.status === 'absent' ? 'absent' : ''}">${item.status === 'present' ? 'Presente' : item.status === 'absent' ? 'Ausente' : esc(item.status || '—')}</span></td></tr>`;
  }).join('');
  return `<div class="client-profile">
    <div class="grid two">
      <div class="stat-card"><div><span class="muted small">ID de cliente</span><div class="stat-value">${esc(client.displayId || client.id)}</div></div></div>
      <div class="stat-card"><div><span class="muted small">Estado</span><div class="stat-value">${esc(client.status || '—')}</div></div></div>
    </div>
    <div class="section-label">Datos personales</div>
    <p><b>Nombre:</b> ${esc(fullName || 'No registrado')}</p>
    <p><b>Teléfono:</b> ${whatsappButton(client.phone, client.phone || 'WhatsApp')}</p>
    <p><b>Fecha de nacimiento:</b> ${esc(birthDate)}</p>
    <p><b>Correo:</b> ${esc(client.email || 'No registrado')}</p>
    <p><b>Fecha de alta:</b> ${esc(joined)}</p>
    <div class="section-label">Horarios asignados</div>
    ${turnLabels.length ? `<ul class="client-profile-turn-list">${assignedTurns.map(turn => `<li><span>${esc(turn.day + ' · ' + turn.start + '–' + turn.end + ' · ' + turn.discipline)}</span><button class="button small danger" data-action="profile-remove-turn" data-client="${esc(client.clientUid || client.id)}" data-turn="${esc(turn.id)}">Quitar</button>${availableTurns.length ? `<button class="button small soft" data-action="profile-change-turn" data-client="${esc(client.clientUid || client.id)}" data-from-turn="${esc(turn.id)}">Cambiar</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted small">No tiene horarios asignados.</p>'}
    ${isActiveClient(client) ? (() => {
      const options = availableTurns.map(turn => `<option value="${esc(turn.id)}">${esc(turn.day + ' · ' + turn.start + '–' + turn.end + ' · ' + turn.discipline)}</option>`).join('');
      return availableTurns.length ? `<div class="client-profile-assign"><label class="field">Horario configurado<select id="profile-turn-select" class="select">${options}</select></label><button class="button primary small" data-action="profile-assign-turn" data-client="${esc(client.clientUid || client.id)}">Asignar horario</button></div>` : '<p class="muted small">No hay otros horarios configurados disponibles para asignar.</p>';
    })() : ''}
    ${clientAssignmentHistoryHtml(assignmentHistory)}
    <div class="section-label">Asistencias</div>
    <div class="grid three">
      <div class="stat-card"><div><span class="muted small">Presentes</span><div class="stat-value">${present}</div></div></div>
      <div class="stat-card"><div><span class="muted small">Ausentes</span><div class="stat-value">${absent}</div></div></div>
      <div class="stat-card"><div><span class="muted small">Asistencia</span><div class="stat-value">${attendanceRate === null ? '—' : attendanceRate + '%'}</div></div></div></div>
    </div>
    <div class="section-label">Últimos registros ${records.length ? `(${Math.min(records.length, 30)} de ${records.length})` : ''}</div>
    ${history ? table(history, ['Fecha', 'Turno', 'Estado']) : '<div class="empty"><strong>Sin asistencias registradas</strong>Cuando se tome asistencia, aparecerá aquí.</div>'}
  </div>`;
}

function clientsPage() {
  const cards = state.clients.map(client => {
    const fullName = `${client.firstName || ""} ${client.lastName || ""}`.trim();
    const clientId = client.clientUid || client.id;
    const phone = client.phone || "";
    return `<article class="client-card">
      <button type="button" class="client-card-open" data-action="client-profile" data-client="${esc(clientId)}" aria-label="Abrir ficha de ${esc(fullName)}">
        <span class="client-card-id">${esc(client.displayId || client.id)}</span>
        <span class="client-card-name">${esc(fullName || "Cliente sin nombre")}</span>
        <span class="client-card-hint">Abrir ficha ›</span>
      </button>
      <div class="client-card-contact">${whatsappEnabled() && phone ? whatsappButton(phone, phone) : `<span class="client-phone">${esc(phone || "Teléfono no registrado")}</span>`}</div>
    </article>`;
  }).join("");
  return `${heading("Clientes", "Tocá el cliente para abrir su ficha. En Pro y Gold, el teléfono permite escribirle por WhatsApp.")}
    <section class="card client-list-card">${cards ? `<div class="client-list">${cards}</div>` : '<div class="empty"><strong>Aún no hay clientes activos</strong>Las altas aprobadas aparecerán aquí.</div>'}</section>`;
}
function turnsForDate(date) { const day = weekDays[date.getDay()]; return visibleTurns().filter(turn => turn.day === day); }
function datePage() {
  if (!hasPaidPlan(state.gym)) return `${heading(new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(selectedDate), 'La gestión de turnos desde el calendario está incluida en Pro y Gold.', '<button class="button" data-page="inicio">← Volver</button>')}<section class="card locked-feature"><div class="locked-feature-icon">🔒</div><h2>Disponible en Pro y Gold</h2><p class="muted">En FREE podés asignar un horario desde la ficha del cliente. La asignación desde el calendario se habilita con Pro o Gold.</p><button class="button primary" data-page="planes">Consultar plan</button></section>`;
  const manageClientTurns = clientTurnManagementEnabled();
  const turns = turnsForDate(selectedDate);
  const title = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(selectedDate);
  const cards = turns.map(turn => {
    const clients = state.clients.filter(client => isActiveClient(client) && (client.assignedTurnIds || []).includes(turn.id));
    const capacity = Math.max(0, Number(turn.capacity) || 0);
    const vacancies = Math.max(0, capacity - clients.length);
    const open = expandedTurnId === turn.id;
    const roster = clients.map(client => {
      const uid = client.clientUid || client.id;
      const name = (client.firstName || '') + ' ' + (client.lastName || '');
      return '<div class="roster-row"><span>' + person(name.trim()) + '<small class="roster-id">' + esc(client.displayId || client.id) + '</small></span><div class="roster-actions"><button class="button small" data-action="attendance" data-client="' + esc(uid) + '" data-turn="' + esc(turn.id) + '" data-status="present">Presente</button><button class="button small danger" data-action="attendance" data-client="' + esc(uid) + '" data-turn="' + esc(turn.id) + '" data-status="absent">Ausente</button>' + (manageClientTurns ? '<button class="button small soft" data-action="move-client-turn" data-client="' + esc(uid) + '" data-turn="' + esc(turn.id) + '">Cambiar</button><button class="button small danger" data-action="remove-client-turn" data-client="' + esc(uid) + '" data-turn="' + esc(turn.id) + '">Quitar</button>' : '') + '</div></div>';
    }).join('');
    const turnPublished = state.catalog.published === true && (state.catalog.turnIds || []).includes(turn.id);
    const slots = manageClientTurns && turnPublished && vacancies > 0 ? Array.from({ length: vacancies }, (_, index) => '<button class="vacant-slot" type="button" data-action="assign-from-turn" data-turn="' + esc(turn.id) + '" data-slot="' + (index + 1) + '"><span class="vacant-slot-mark">＋</span><span>Vacante ' + (index + 1) + '</span><small>Asignar cliente</small></button>').join('') : '';
    const vacancyMessage = !manageClientTurns
      ? '<p class="small muted">La gestión de asignaciones está disponible en PRO y GOLD.</p>'
      : !turnPublished
        ? '<p class="small muted">Publicá el catálogo para asignar clientes a este turno.</p>'
        : vacancies > 0
          ? ''
          : '<p class="small muted">No quedan vacantes en este turno.</p>';
    return '<article class="turn-day"><button class="turn-day-button" type="button" data-action="toggle-turn" data-turn="' + esc(turn.id) + '" aria-expanded="' + open + '"><span class="turn-hour">' + esc(turn.start) + '–' + esc(turn.end) + '</span><span><b>' + esc(turn.discipline) + '</b><small>' + clients.length + ' clientes asignados</small></span><span class="vacancy-count">' + vacancies + ' vacantes</span><span class="turn-chevron">' + (open ? '−' : '＋') + '</span></button>' + (open ? '<div class="roster"><div class="roster-head"><b>Clientes de este turno</b><span>' + clients.length + ' / ' + esc(capacity) + '</span></div>' + (clients.length > capacity ? '<p class="small status absent">ATENCIÓN: cupo excedido (' + clients.length + ' / ' + capacity + '). No se pueden asignar más clientes hasta liberar lugares.</p>' : '') + (roster || '<p class="small muted">Todavía no hay clientes asignados.</p>') + (slots ? '<div class="vacant-slots">' + slots + '</div>' : vacancyMessage) + '</div>' : '') + '</article>';
  }).join('');
  return heading(title, 'Tocá un turno para ver sus clientes y vacantes. Los nombres permanecen ocultos hasta abrirlo.', '<button class="button" data-page="inicio">← Volver</button>') + '<section class="card">' + (turns.length ? cards : '<div class="empty"><strong>No hay turnos configurados para este día</strong>Agregalos desde Configuración.</div>') + '</section>';
}
function cashPage() {
  if (!hasPaidPlan(state.gym)) return `${heading('Caja monetaria', 'Herramienta incluida en los planes Pro y Gold.')}<section class="card locked-feature"><div class="locked-feature-icon">🔒</div><h2>Disponible en Pro y Gold</h2><p class="muted">Los movimientos de Caja se conservan. Para consultarlos o registrarlos, el gimnasio necesita un plan Pro o Gold activo.</p><button class="button primary" data-page="planes">Consultar plan</button></section>`;
  if (!can('manageCash')) return `${heading('Caja monetaria', 'Tu cuenta no tiene permiso para consultar la Caja.')}<section class="card"><p class="muted">Consultá con el dueño del gimnasio.</p></section>`;
 const rows = state.cash.map(entry => `<tr><td>${esc(entry.date)}</td><td>${esc(entry.category)}</td><td>${esc(entry.note || '—')}</td><td><span class="status ${entry.type === 'expense' ? 'absent' : ''}">${entry.type === 'income' ? 'Ingreso' : 'Egreso'}</span></td><td>${money.format(entry.amount)}</td></tr>`).join(''); const income = state.cash.filter(entry => entry.type === 'income').reduce((sum, entry) => sum + Number(entry.amount), 0); const expense = state.cash.filter(entry => entry.type === 'expense').reduce((sum, entry) => sum + Number(entry.amount), 0); return `${heading('Caja monetaria', 'Ingresos y egresos manuales, categorías y balance.', '<button class="button primary" data-action="new-cash">＋ Registrar movimiento</button>')}<section class="card"><div class="grid three"><div class="stat-card"><div><span class="muted small">Ingresos</span><div class="stat-value">${money.format(income)}</div></div></div><div class="stat-card"><div><span class="muted small">Egresos</span><div class="stat-value">${money.format(expense)}</div></div></div><div class="stat-card"><div><span class="muted small">Balance</span><div class="stat-value">${money.format(income - expense)}</div></div></div></div><div class="section-label">Movimientos</div>${rows ? table(rows, ['Fecha', 'Categoría', 'Detalle', 'Tipo', 'Importe']) : '<div class="empty"><strong>Sin movimientos</strong>Registrá un ingreso o egreso manual.</div>'}</section>`; }
function scheduleRowHtml(turn = {}) {
  const days = ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
  return `<div class="schedule-editor-row" data-schedule-row data-turn-id="${esc(turn.id || '')}" data-enrolled="${Number(turn.enrolled)||0}" data-waitlist="${turn.waitlist !== false}">
    <label class="field">Día<select class="select schedule-day">${days.map(day => `<option ${turn.day === day ? 'selected' : ''}>${day}</option>`).join('')}</select></label>
    <label class="field">Desde<input class="schedule-start" type="time" value="${esc(turn.start || '08:00')}"></label>
    <label class="field">Hasta<input class="schedule-end" type="time" value="${esc(turn.end || '09:00')}"></label>
    <label class="field">Disciplina<input class="schedule-discipline" value="${esc(turn.discipline || '')}" placeholder="Ej. Funcional"></label>
    <label class="field">Profesor a cargo (opcional)<input class="schedule-instructor" value="${esc(turn.instructor || '')}" placeholder="Nombre del profesor"></label>
    <label class="field">Cupo<input class="schedule-capacity" type="number" min="1" value="${Number(turn.capacity) || 10}"></label>
    <button class="button small danger" type="button" data-action="remove-schedule-row">Quitar</button>
  </div>`;
}
function pollOptionRowHtml(turn = {}) {
  const days = ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
  return `<div class="schedule-editor-row poll-option-row" data-poll-option-row>
    <label class="field">Día<select class="select poll-option-day">${days.map(day => `<option ${turn.day === day ? 'selected' : ''}>${day}</option>`).join('')}</select></label>
    <label class="field">Desde<input class="poll-option-start" type="time" value="${esc(turn.start || '')}"></label>
    <label class="field">Hasta<input class="poll-option-end" type="time" value="${esc(turn.end || '')}"></label>
    <label class="field">Curso / disciplina<input class="poll-option-course" value="${esc(turn.discipline || '')}" placeholder="Ej. Funcional"></label>
    <label class="field">Profesor a cargo<input class="poll-option-instructor" value="${esc(turn.instructor || '')}" placeholder="Nombre del profesor"></label>
    <button class="button small danger" type="button" data-action="remove-poll-option">Quitar</button>
  </div>`;
}
function scheduleDayGroupHtml(day, turns) {
  const dayTurns = turns.filter(turn => turn.day === day).sort((a,b) => String(a.start).localeCompare(String(b.start)));
  const rows = dayTurns.map(scheduleRowHtml).join('');
  const countLabel = dayTurns.length === 0 ? 'Sin horarios' : `${dayTurns.length} ${dayTurns.length === 1 ? 'horario' : 'horarios'}`;
  return `<details class="schedule-day-group" data-schedule-day-group="${day}"><summary><span>${day}</span><span class="schedule-day-count" data-schedule-count>${countLabel}</span></summary><div class="schedule-day-content"><div class="schedule-day-rows">${rows || '<p class="small muted schedule-empty-day">Todavía no hay horarios este día.</p>'}</div><button class="button small schedule-add-day" data-action="add-schedule-row" data-day="${day}">＋ Agregar horario</button></div></details>`;
}
function refreshScheduleDayCount(group) {
  if (!group) return;
  const count = group.querySelectorAll('[data-schedule-row]').length;
  const label = count === 0 ? 'Sin horarios' : `${count} ${count === 1 ? 'horario' : 'horarios'}`;
  const counter = group.querySelector('[data-schedule-count]');
  if (counter) counter.textContent = label;
  group.querySelector('.schedule-empty-day')?.remove();
  if (!count && !group.querySelector('.schedule-empty-day')) group.querySelector('.schedule-day-rows')?.insertAdjacentHTML('beforeend','<p class="small muted schedule-empty-day">Todavía no hay horarios este día.</p>');
}
function settingsPage() {
  if (!canManageGym()) return `${heading('Configuración', 'Tu cuenta no tiene permiso para modificar horarios o catálogo.')}<section class="card"><p class="muted">Consultá con el dueño del gimnasio.</p></section>`;

  const turns = state.catalog.turns || [];
  const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const groups = days.map(day => scheduleDayGroupHtml(day, turns)).join('');
  const onlyAttentionDays = calendarShowsOnlyScheduledDays(membership.gymId, user.uid);
  return `${heading('Configuración', 'Datos del gimnasio y horarios de actividades.')}
    <section class="card">
      <div class="card-head"><h2>Datos del gimnasio</h2></div>
      <label class="field">Nombre del gimnasio<input id="gym-name" value="${esc(state.gym.name)}"></label>
      <label class="field">Plazo de aviso de ausencia (horas)<input id="absence-hours" type="number" min="0" value="${Number(state.gym.absenceNoticeHours || 12)}"></label>
      <button class="button primary" data-action="save-gym">Guardar configuración</button>
    </section>
    <section class="card calendar-home-preference">
      <div class="card-head"><h2>Calendario de Inicio</h2></div>
      <label class="consent calendar-attendance-toggle"><input class="calendar-config-only-attention" type="checkbox" ${onlyAttentionDays ? 'checked' : ''}><span><b>Mostrar solo días con atención configurada</b><small>Desactivado: se muestra el mes completo, incluidos los días sin horarios.</small></span></label>
    </section>
    <section class="card schedule-settings-card">
      <div class="card-head"><h2>Programación de horarios</h2><div class="schedule-collapse-actions"><button class="button small" type="button" data-action="collapse-programming">Ocultar</button><button class="button small soft" type="button" data-action="expand-programming" hidden>Mostrar</button></div></div>
      <div id="schedule-programming-content">
      <p class="small muted">Tocá un día para abrir o cerrar sus horarios. Cada día permanece plegado hasta que lo selecciones.</p>
      <label class="consent"><input id="allow-overlaps" type="checkbox" ${state.catalog.allowScheduleOverlaps ? 'checked' : ''}><span>Permitir superposición de horarios (distintas disciplinas o instructores).</span></label>
      <div id="schedule-editor" class="schedule-day-groups">${groups}</div>
      <div class="section-label">Publicación del catálogo</div>
      <label class="field">Nombre público<input id="catalog-name" value="${esc(state.catalog.gymName || state.gym.name)}"></label>
      <label class="consent"><input id="catalog-published" type="checkbox" ${state.catalog.published ? 'checked' : ''}><span>Publicar estos horarios para clientes.</span></label>
      <p class="small muted">En desarrollo, cualquier catálogo publicado puede recibir solicitudes de alta. Usá datos ficticios durante las pruebas.</p>
      <button class="button primary" data-action="save-schedule">Guardar horarios y publicar configuración</button>
      <p class="small muted">Compartí el catálogo público exclusivo de este gimnasio.</p>
      <button class="button soft" type="button" data-action="copy-catalog-link">Copiar enlace del catálogo</button>
      </div>
    </section>
    <section class="card schedule-poll-settings">
      <div class="card-head"><h2>Encuesta de nuevos horarios</h2></div>
      <p class="small muted">Consultá a clientes activos y personas en lista de espera o con solicitudes pendientes. Los votos son privados entre clientes; solo el gimnasio ve el recuento.</p>
      <label class="field">Pregunta o actividad<input id="poll-title" maxlength="120" placeholder="¿Qué horario te vendría mejor?"></label>
      <p class="small muted">Cada respuesta se configura como un horario, con curso y profesor a cargo.</p>
      <div id="poll-options-editor" class="schedule-day-rows">${pollOptionRowHtml({day:'Lunes'})}${pollOptionRowHtml({day:'Martes'})}</div>
      <div class="poll-option-actions">
        <button class="button small soft" type="button" data-action="add-poll-option">＋ Agregar respuesta</button>
        <label class="field poll-schedule-picker">Agregar desde la programación<select id="poll-schedule-source" class="select">${turns.map((turn,index) => `<option value="${index}">${esc(turn.day)} · ${esc(turn.start)}–${esc(turn.end)} · ${esc(turn.discipline)}${turn.instructor ? ` · Prof. ${esc(turn.instructor)}` : ''}</option>`).join('') || '<option value="">No hay horarios programados</option>'}</select></label>
        <button class="button small" type="button" data-action="add-poll-scheduled-turn" ${turns.length ? '' : 'disabled'}>＋ Agregar horario</button>
      </div>
      <label class="field">Cierre de la encuesta<input id="poll-closes-at" type="datetime-local"></label>
      <label class="consent"><input id="poll-multiple" type="checkbox"><span>Permitir seleccionar más de una opción.</span></label>
      <button class="button primary" data-action="create-schedule-poll">Publicar encuesta</button>
      <div class="section-label">Encuestas y resultados</div>
      ${(state.polls || []).map(poll => `<article class="poll-result"><h3>${esc(poll.title)}</h3><p class="small muted">${poll.status === 'open' && poll.closesAt?.toDate?.().getTime() > Date.now() ? 'Abierta' : 'Cerrada'} · ${poll.voteCount || 0} votos</p><ul>${(poll.options || []).map(option => `<li>${esc(option)} — <b>${poll.counts?.[option] || 0}</b></li>`).join('')}</ul>${poll.status === 'open' ? `<button class="button small" data-action="close-schedule-poll" data-id="${esc(poll.id)}">Cerrar encuesta</button>` : ''}</article>`).join('') || '<p class="small muted">Todavía no hay encuestas.</p>'}
    </section>`;
}
function teamPage() {
  if (membership.role !== 'owner') return `${heading('Equipo', 'Solo el dueño puede administrar el equipo.')}<section class="card"><p class="muted">Consultá con el dueño del gimnasio.</p></section>`;
  const plan = effectivePlan(state.gym);
  const members = state.team.members || [];
  const invitations = state.team.invitations || [];
  const accountCount = members.filter(member => member.active).length + invitations.length;
  const atProLimit = plan === 'pro' && accountCount >= 3;
  if (!['pro', 'gold'].includes(plan)) {
    const linkedMembers = members.filter(member => member.role !== 'owner' && member.active).map(member =>
      `<div class="team-invitation-row"><div><b>${esc(member.name || 'Empleado')}</b><p class="small muted">${esc(member.email || '')} · Acceso bloqueado por plan</p></div><button class="button small danger" data-action="deactivate-team-member" data-uid="${esc(member.uid)}">Desactivar cuenta</button></div>`).join('');
    const pendingInvites = invitations.map(invite =>
      `<div class="team-invitation-row"><div><b>${esc(invite.email)}</b><p class="small muted">Invitación pendiente</p></div><button class="button small danger" data-action="revoke-team-invitation" data-id="${esc(invite.id)}">Revocar</button></div>`).join('');
    return `${heading('Equipo', 'Sumá profesionales y organizá sus horarios y permisos.')}
      <section class="card locked-feature"><div class="locked-feature-icon">🔒</div><h2>Disponible en Pro y Gold</h2><p class="muted">El plan Gratis incluye una sola cuenta: la del dueño. Pro permite hasta 3 cuentas en total; Gold permite usuarios internos ilimitados y permisos avanzados.</p><button class="button primary" data-page="planes">Conocer planes</button></section>
      <section class="card"><h2>Cuentas vinculadas</h2><p class="small muted">Los empleados no pueden ingresar mientras el gimnasio esté en Gratis. Podés desactivar las cuentas sobrantes; sus datos y registros históricos se conservan.</p>${linkedMembers || '<p class="small muted">No hay empleados activos.</p>'}${pendingInvites}</section>`;
  }
  const permissionInputs = (selected = {}, prefix = 'new') => teamPermissionLabels.map(([key, label]) => {
    const disabled = plan !== 'gold' && goldOnlyPermissions.has(key);
    return `<label class="team-check ${disabled ? 'disabled' : ''}"><input type="checkbox" ${selected[key] === true && !disabled ? 'checked' : ''} data-permission="${key}" ${prefix === 'new' ? 'data-new-permission' : ''} ${disabled ? 'disabled' : ''}><span>${label}${disabled ? ' · Gold' : ''}</span></label>`;
  }).join('');
  const turnInputs = (selected = [], prefix = 'new') => (state.catalog.turns || []).map(turn =>
    `<label class="team-check"><input type="checkbox" value="${esc(turn.id)}" ${selected.includes(turn.id) ? 'checked' : ''} data-turn="${esc(turn.id)}" ${prefix === 'new' ? 'data-new-turn' : ''}><span>${esc(turn.day)} · ${esc(turn.start)} · ${esc(turn.discipline)}</span></label>`
  ).join('') || '<p class="small muted">Primero configurá horarios para poder asignarlos.</p>';
  const legacyPermissions = member => {
    if (member.permissions && Object.keys(member.permissions).length) return member.permissions;
    const defaults = member.role === 'complete' ? teamPermissionLabels.map(([key]) => key)
      : member.role === 'intermediate' ? ['viewSchedule', 'viewClients', 'viewRequests', 'takeAttendance']
      : member.role === 'basic' ? ['viewSchedule'] : [];
    return Object.fromEntries(defaults.map(key => [key, true]));
  };
  const memberCards = members.filter(member => member.role !== 'owner' && member.active).map(member => `
    <article class="team-member card" data-team-member data-uid="${esc(member.uid)}">
      <div class="card-head"><div><h3>${esc(member.name || 'Empleado')}</h3><p class="small muted">${esc(member.email || '')}</p></div><span class="status">${member.active ? 'Activo' : 'Inactivo'}</span></div>
      <div class="section-label">Permisos individuales</div><div class="team-check-grid">${permissionInputs(legacyPermissions(member), 'member')}</div>
      <div class="section-label">Horarios asignados</div><div class="team-check-grid">${turnInputs(member.assignedTurnIds || [], 'member')}</div>
      <div class="team-actions"><button class="button primary small" data-action="save-team-member" data-uid="${esc(member.uid)}">Guardar cambios</button><button class="button danger small" data-action="deactivate-team-member" data-uid="${esc(member.uid)}">Desactivar acceso</button></div>
    </article>`).join('');
  const invitationRows = invitations.map(invite => `
    <div class="team-invitation-row"><div><b>${esc(invite.email)}</b><p class="small muted">Vence: ${new Date(invite.expiresAt).toLocaleDateString('es-AR')}</p></div><button class="button small danger" data-action="revoke-team-invitation" data-id="${esc(invite.id)}">Revocar</button></div>`).join('');
  return `${heading('Equipo', 'Invitá empleados, asignales horarios y definí qué pueden hacer.')}
    <section class="card">
      <div class="card-head"><h2>Uso de cuentas</h2><span class="status">${plan.toUpperCase()}</span></div>
      <p class="muted">${plan === 'pro' ? accountCount + ' de 3 cuentas ocupadas. El límite incluye al dueño y las invitaciones pendientes.' : accountCount + ' cuentas ocupadas. Gold no tiene límite de usuarios internos.'}</p>
    </section>
    <section class="card team-invite-card">
      <div class="card-head"><h2>Invitar a un empleado</h2></div>
      <label class="field">Nombre del empleado<input id="team-invite-name" maxlength="120" required placeholder="Nombre y apellido"></label>
      <label class="field">Correo electrónico<input id="team-invite-email" type="email" maxlength="254" required placeholder="empleado@correo.com"></label>
      <div class="section-label">Permisos que tendrá</div><div class="team-check-grid" data-team-new-permissions>${permissionInputs({}, 'new')}</div>
      <div class="section-label">Horarios que tendrá asignados</div><div class="team-check-grid" data-team-new-turns>${turnInputs([], 'new')}</div>
      <p class="small muted">La invitación vence en 7 días. El empleado debe ingresar con el correo indicado y verificarlo. Después podés copiarle el enlace para que complete el alta.</p>
      ${atProLimit ? '<p class="small muted">Llegaste al límite de 3 cuentas del plan Pro. Para sumar otra persona, desactivá una cuenta o pasá a Gold.</p>' : ''}<button class="button primary" data-action="create-team-invitation" ${atProLimit ? 'disabled' : ''}>Crear invitación</button>
    </section>
    <section class="card">
      <div class="card-head"><h2>Invitaciones pendientes</h2><span class="status">${invitations.length}</span></div>
      ${invitationRows || '<p class="small muted">No hay invitaciones pendientes.</p>'}
    </section>
    <section class="card">
      <div class="card-head"><h2>Empleados</h2><span class="status">${members.filter(member => member.active && member.role !== 'owner').length} activos</span></div>
      ${memberCards || '<p class="small muted">Todavía no hay empleados incorporados.</p>'}
    </section>`;
}

function plansPage() {
  if (membership.role !== 'owner') return `${heading('Planes de GimAPP', 'Solo el dueño del gimnasio puede consultar esta sección.')}<section class="card"><p class="muted">Consultá con el dueño del gimnasio.</p></section>`;

  const plan = String(state.gym?.plan || 'free').trim().toLowerCase();
  return `${heading('Planes de GimAPP', 'La asignación y modificación de planes se administra desde TusAPP Admin.')}
    <section class="card">
      <h2>Plan actual: ${esc(plan.toUpperCase())}</h2>
      <p class="muted">El administrador autorizado de TusAPP asigna o modifica el plan de este gimnasio. Para consultar un cambio, comunicate con el equipo de TusAPP.</p>
      <p class="muted">La asignación administrativa no representa un cobro. Los pagos automáticos todavía no están conectados.</p>
      <p class="muted">Para consultas: <a href="mailto:tusappasistente@gmail.com">tusappasistente@gmail.com</a>.</p>
    </section>`;
}
function view() {
  if (page === 'solicitudes' && !(can('viewRequests') || can('approveRequests'))) page = 'inicio';
  if (page === 'clientes' && !(can('viewClients') || can('manageClients') || can('takeAttendance'))) page = 'inicio';
  if (page === 'fecha' && !(can('viewSchedule') || can('takeAttendance'))) page = 'inicio';
  if (page === 'caja' && !can('manageCash')) page = 'inicio';
  if (page === 'configuracion' && !canManageGym()) page = 'inicio';
  if (['planes', 'equipo'].includes(page) && membership.role !== 'owner') page = 'inicio';
  return ({ inicio: home, solicitudes: requestsPage, clientes: clientsPage, fecha: datePage, caja: cashPage, configuracion: settingsPage, equipo: teamPage, planes: plansPage }[page] || home)();
}
async function render() { app.innerHTML = '<div class="empty"><strong>Cargando…</strong></div>'; try { await load(); nav.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.page === page)); document.querySelector('.page-content')?.classList.toggle('home-page-content', page === 'inicio'); app.innerHTML = view(); bindCalendarSettings(app, membership.gymId, user.uid, render, toast); } catch (error) { app.innerHTML = `<div class="empty"><strong>No se pudieron cargar los datos</strong>${esc(error.message)}</div>`; } }

nav.addEventListener('click', event => { const item = event.target.closest('[data-page]'); if (item) { page = item.dataset.page; render(); } });
app.addEventListener('change', event => {
  const select = event.target.closest('.schedule-day');
  if (!select) return;
  const row = select.closest('[data-schedule-row]');
  const source = row?.closest('[data-schedule-day-group]');
  const destination = app.querySelector(`[data-schedule-day-group="${select.value}"]`);
  if (!row || !source || !destination || source === destination) return;
  destination.querySelector('.schedule-day-rows')?.append(row);
  destination.open = true;
  refreshScheduleDayCount(source);
  refreshScheduleDayCount(destination);
});

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action], [data-date], [data-page], [data-close]'); if (!button) return;
  if (button.dataset.page) { event.preventDefault(); page = button.dataset.page; render(); return; }
  if (button.dataset.date) { selectedDate = new Date(`${button.dataset.date}T12:00:00`); page = 'fecha'; render(); return; }
  const action = button.dataset.action;
  if (action === 'copy-catalog-link') { await copyOwnCatalogUrl(); return; }
  if (action === 'create-team-invitation') {
    try {
      const name = document.querySelector('#team-invite-name').value.trim();
      const email = document.querySelector('#team-invite-email').value.trim();
      const permissions = Object.fromEntries([...document.querySelectorAll('[data-new-permission]')].map(input => [input.dataset.permission, input.checked]));
      const assignedTurnIds = [...document.querySelectorAll('[data-new-turn]:checked')].map(input => input.value);
      const result = await createTeamInvitation({ gymId: membership.gymId, name, email, permissions, assignedTurnIds });
      const inviteUrl = new URL('../index.html', window.location.href);
      inviteUrl.searchParams.set('gym', membership.gymId);
      inviteUrl.searchParams.set('invite', result.invitationId);
      const link = inviteUrl.toString();
      openModal('Invitación creada', `<p>Compartí este enlace con <b>${esc(email)}</b>. Solo esa dirección podrá aceptarlo y vence en 7 días.</p><label class="field">Enlace de invitación<input id="team-invite-link" readonly value="${esc(link)}"></label>`, `<button class="button" data-close>Cerrar</button><button class="button primary" data-action="copy-team-link" data-link="${esc(link)}">Copiar enlace</button>`);
      render();
    } catch (error) { toast(error?.message || 'No se pudo crear la invitación.'); }
  }
  if (action === 'copy-team-link') {
    try { await navigator.clipboard.writeText(button.dataset.link); toast('Enlace copiado.'); }
    catch { document.querySelector('#team-invite-link')?.select(); toast('Seleccioná y copiá el enlace manualmente.'); }
  }
  if (action === 'save-team-member') {
    try {
      const memberCard = button.closest('[data-team-member]');
      const permissions = Object.fromEntries([...memberCard.querySelectorAll('[data-permission]')].map(input => [input.dataset.permission, input.checked]));
      const assignedTurnIds = [...memberCard.querySelectorAll('[data-turn]:checked')].map(input => input.value);
      await updateTeamMember({ gymId: membership.gymId, memberUid: button.dataset.uid, permissions, assignedTurnIds });
      toast('Permisos y horarios actualizados.');
      render();
    } catch (error) { toast(error?.message || 'No se pudieron guardar los cambios.'); }
  }
  if (action === 'deactivate-team-member') {
    if (!confirm('¿Desactivar el acceso de este empleado? Sus datos y registros históricos se conservarán.')) return;
    try { await deactivateTeamMember({ gymId: membership.gymId, memberUid: button.dataset.uid }); toast('Acceso desactivado.'); render(); }
    catch (error) { toast(error?.message || 'No se pudo desactivar el acceso.'); }
  }
  if (action === 'revoke-team-invitation') {
    if (!confirm('¿Revocar esta invitación pendiente?')) return;
    try { await revokeTeamInvitation({ gymId: membership.gymId, invitationId: button.dataset.id }); toast('Invitación revocada.'); render(); }
    catch (error) { toast(error?.message || 'No se pudo revocar la invitación.'); }
  }

  if (action === 'today') { month = new Date(); render(); }
  if (action === 'prev-month') { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); render(); }
  if (action === 'next-month') { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); render(); }
  if (action === 'approve-request') {
    button.disabled = true;
    try { await approveRequest({ gymId: membership.gymId, requestId: button.dataset.id, actorUid: user.uid }); toast('Solicitud aprobada y cupos actualizados.'); await render(); }
    catch (error) { toast(error?.message || 'No se pudo aprobar la solicitud.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'reject-request') {
    button.disabled = true;
    try { await rejectRequest({ gymId: membership.gymId, requestId: button.dataset.id, actorUid: user.uid }); toast('Solicitud rechazada.'); await render(); }
    catch (error) { toast(error?.message || 'No se pudo rechazar la solicitud.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'client-profile') {
    if (!(can('viewClients') || can('manageClients'))) { toast('Tu permiso no incluye consultar la ficha personal del cliente.'); return; }
    const client = state.clients.find(item => (item.clientUid || item.id) === button.dataset.client);
    if (!client) { toast('No se encontró la ficha de este cliente.'); return; }
    button.disabled = true;
    try {
      const clientUid = client.clientUid || client.id;
      const [attendanceResult, historyResult] = await Promise.all([
        getClientAttendance({ gymId: membership.gymId, clientUid }).then(records => ({ records })).catch(error => ({ error })),
        getClientAssignmentHistory({ gymId: membership.gymId, clientUid }).then(assignmentHistory => ({ assignmentHistory })).catch(error => ({ error })),
      ]);
      const records = attendanceResult.records || [];
      const assignmentHistory = historyResult.assignmentHistory || [];
      const loadWarnings = [
        attendanceResult.error ? 'No se pudo cargar el historial de asistencias.' : '',
        historyResult.error ? 'No se pudo cargar el historial de turnos.' : '',
      ].filter(Boolean);
      const warningHtml = loadWarnings.length
        ? '<div class="empty"><strong>Ficha cargada con información parcial</strong>' + loadWarnings.map(esc).join(' ') + '</div>'
        : '';
      openModal(`Ficha · ${esc(client.firstName || '')} ${esc(client.lastName || '')}`, warningHtml + clientProfileHtml(client, records, assignmentHistory), '<button class="button" data-close>Cerrar</button>');
    } catch (error) {
      toast(error?.message || 'No se pudo cargar la ficha del cliente.');
    } finally {
      if (button.isConnected) button.disabled = false;
    }
    return;
  }
  if (action === 'profile-assign-turn') {
    if (!can('manageClients')) { toast('Tu cuenta no tiene permiso para asignar clientes.'); return; }
    const turnId = document.querySelector('#profile-turn-select')?.value;
    const clientUid = button.dataset.client;
    if (!turnId || !clientUid) { toast('Elegí un horario configurado.'); return; }
    const selectedTurn = state.catalog.turns.find(turn => turn.id === turnId);
    const enrolled = state.clients.filter(client => isActiveClient(client) && Array.isArray(client.assignedTurnIds) && client.assignedTurnIds.includes(turnId)).length;
    const capacity = Number(selectedTurn?.capacity);
    if (selectedTurn && Number.isFinite(capacity) && enrolled >= capacity) {
      toast(`Este turno está completo (${enrolled}/${capacity}). No se asignó el cliente.`);
      return;
    }
    button.disabled = true;
    try {
      const result = await assignClientToTurn({ gymId: membership.gymId, clientUid, actorUid: user.uid, turnId });
      modal.close(); toast(result?.catalogSynced === false ? 'Horario asignado e historial guardado; falta sincronizar el catálogo público.' : 'Horario asignado y movimiento registrado en la ficha.'); await render();
    } catch (error) { toast(error?.message || 'No se pudo asignar el horario.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'profile-change-turn') {
    const toTurnId = document.querySelector('#profile-turn-select')?.value;
    const fromTurnId = button.dataset.fromTurn, clientUid = button.dataset.client;
    if (!toTurnId || !fromTurnId || !clientUid) { toast('Elegí el horario nuevo.'); return; }
    button.disabled = true;
    try {
      const result = await changeClientTurn({ gymId: membership.gymId, clientUid, actorUid: user.uid, fromTurnId, turnId: toTurnId });
      modal.close(); toast(result?.catalogSynced === false ? 'Horario cambiado e historial guardado; falta sincronizar el catálogo público.' : 'Horario cambiado y movimiento registrado en la ficha.'); await render();
    } catch (error) { toast(error?.message || 'No se pudo cambiar el horario.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'profile-remove-turn') {
    const clientUid = button.dataset.client, turnId = button.dataset.turn;
    if (!confirm('¿Quitar al cliente de este horario? No se eliminará su ficha ni sus asistencias.')) return;
    button.disabled = true;
    try {
      const result = await removeClientFromTurn({ gymId: membership.gymId, clientUid, actorUid: user.uid, turnId });
      modal.close(); toast(result?.catalogSynced === false ? 'Cliente quitado; ficha e historial conservados. Falta sincronizar el catálogo público.' : 'Cliente quitado del horario; ficha e historial conservados.'); await render();
    } catch (error) { toast(error?.message || 'No se pudo quitar el horario.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'toggle-turn') { expandedTurnId = expandedTurnId === button.dataset.turn ? null : button.dataset.turn; render(); return; }
  if (action === 'assign-from-turn') {
    if (!clientTurnManagementEnabled()) { toast('La administración de turnos de clientes está disponible en PRO y GOLD.'); return; }
    const turnId = button.dataset.turn;
    const eligible = state.clients.filter(client => isActiveClient(client) && !(client.assignedTurnIds || []).includes(turnId));
    if (!eligible.length) { toast('No hay clientes activos disponibles para asignar a este turno.'); return; }
    const options = eligible.map(client => '<option value="' + esc(client.clientUid || client.id) + '">' + esc((client.firstName || '') + ' ' + (client.lastName || '') + ' · ' + (client.displayId || client.id)) + '</option>').join('');
    openModal('Asignar cliente a la vacante', '<p class="small muted">Se muestran clientes activos que todavía no están asignados a este turno. Pueden estar asignados a otros turnos.</p><label class="field">Cliente<select id="assignment-client" class="select">' + options + '</select></label>', '<button class="button" data-close>Cancelar</button><button class="button primary" data-action="confirm-assign-client" data-turn="' + esc(turnId) + '">Asignar</button>');
    return;
  }
  if (action === 'confirm-assign-client') {
    if (!clientTurnManagementEnabled()) { toast('La administración de turnos de clientes está disponible en PRO y GOLD.'); return; }
    const clientUid = document.querySelector('#assignment-client')?.value;
    if (!clientUid) { toast('Elegí un cliente.'); return; }
    button.disabled = true;
    try { const result = await assignClientToTurn({ gymId: membership.gymId, clientUid, actorUid: user.uid, turnId: button.dataset.turn }); modal.close(); expandedTurnId = button.dataset.turn; toast(result?.catalogSynced === false ? 'Cliente asignado e historial guardado. El catálogo público requiere sincronización por un administrador.' : 'Cliente asignado y movimiento registrado en su ficha.'); await render(); }
    catch (error) { toast(error?.message || 'No se pudo asignar el cliente.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'move-client-turn') {
    if (!clientTurnManagementEnabled()) { toast('La administración de turnos de clientes está disponible en PRO y GOLD.'); return; }
    const clientUid = button.dataset.client, fromTurnId = button.dataset.turn;
    const publishedTurnIds = new Set(state.catalog.published === true ? (state.catalog.turnIds || []) : []);
    const choices = state.catalog.turns.filter(turn => turn.id !== fromTurnId
      && publishedTurnIds.has(turn.id)
      && Math.max(0, Number(turn.capacity) - state.clients.filter(client => isActiveClient(client) && (client.assignedTurnIds || []).includes(turn.id)).length) > 0)
      .map(turn => '<option value="' + esc(turn.id) + '">' + esc(turn.day + ' · ' + turn.start + '–' + turn.end + ' · ' + turn.discipline) + '</option>').join('');
    if (!choices) { toast('No hay otro turno configurado para cambiar al cliente.'); return; }
    openModal('Cambiar turno del cliente', '<p class="small muted">El cambio se registra en la ficha del cliente. Si el turno destino está completo, no se modificará nada.</p><label class="field">Nuevo turno<select id="change-turn-target" class="select">' + choices + '</select></label>', '<button class="button" data-close>Cancelar</button><button class="button primary" data-action="confirm-change-client-turn" data-client="' + esc(clientUid) + '" data-from-turn="' + esc(fromTurnId) + '">Cambiar turno</button>');
    return;
  }
  if (action === 'confirm-change-client-turn') {
    if (!clientTurnManagementEnabled()) { toast('La administración de turnos de clientes está disponible en PRO y GOLD.'); return; }
    const toTurnId = document.querySelector('#change-turn-target')?.value;
    if (!toTurnId) { toast('Elegí el turno destino.'); return; }
    button.disabled = true;
    try { const result = await changeClientTurn({ gymId: membership.gymId, clientUid: button.dataset.client, actorUid: user.uid, fromTurnId: button.dataset.fromTurn, turnId: toTurnId }); modal.close(); expandedTurnId = button.dataset.fromTurn; toast(result?.catalogSynced === false ? 'Turno cambiado e historial guardado. El catálogo público requiere sincronización por un administrador.' : 'Turno cambiado y registrado en la ficha.'); await render(); }
    catch (error) { toast(error?.message || 'No se pudo cambiar el turno.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'remove-client-turn') {
    if (!clientTurnManagementEnabled()) { toast('La administración de turnos de clientes está disponible en PRO y GOLD.'); return; }
    if (!confirm('¿Quitar al cliente de este turno? No se eliminará su ficha ni su historial de asistencias.')) return;
    button.disabled = true;
    try { const result = await removeClientFromTurn({ gymId: membership.gymId, clientUid: button.dataset.client, actorUid: user.uid, turnId: button.dataset.turn }); expandedTurnId = button.dataset.turn; toast(result?.catalogSynced === false ? 'Cliente quitado; ficha e historial conservados. El catálogo público requiere sincronización por un administrador.' : 'Cliente quitado del turno; la ficha y las asistencias se conservaron.'); await render(); }
    catch (error) { toast(error?.message || 'No se pudo quitar al cliente del turno.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'attendance' && !can('takeAttendance')) { toast('Tu cuenta no tiene permiso para registrar asistencia.'); return; }
  if (action === 'attendance') { button.disabled = true; try { await saveAttendance({ gymId: membership.gymId, trainerUid: user.uid, clientUid: button.dataset.client, turnId: button.dataset.turn, date: dateKey(selectedDate), status: button.dataset.status }); toast('Asistencia guardada y registrada en la ficha.'); } catch (error) { toast(error?.message || 'No se pudo guardar la asistencia.'); } finally { if (button.isConnected) button.disabled = false; } }
  if (action === 'new-cash') openModal('Registrar movimiento', '<label class="field">Tipo<select id="cash-type" class="select"><option value="income">Ingreso</option><option value="expense">Egreso</option></select></label><label class="field">Importe<input id="cash-amount" type="number" min="1"></label><label class="field">Categoría<input id="cash-category"></label><label class="field">Detalle<input id="cash-note"></label><label class="field">Fecha<input id="cash-date" type="date" value="' + dateKey(new Date()) + '"></label>', '<button class="button" data-close>Cancelar</button><button class="button primary" data-action="save-cash">Guardar</button>');
  if (action === 'save-cash') { await addCashEntry({ gymId: membership.gymId, type: document.querySelector('#cash-type').value, amount: document.querySelector('#cash-amount').value, category: document.querySelector('#cash-category').value, note: document.querySelector('#cash-note').value, date: document.querySelector('#cash-date').value, actorUid: user.uid }); modal.close(); toast('Movimiento guardado.'); render(); }
  if (action === 'add-schedule-row') {
    const day = button.dataset.day || 'Lunes';
    const group = app.querySelector(`[data-schedule-day-group="${day}"]`);
    const editor = group?.querySelector('.schedule-day-rows');
    if (!group || !editor) { toast('No se encontró el día seleccionado.'); return; }
    editor.querySelector('.schedule-empty-day')?.remove();
    editor.insertAdjacentHTML('beforeend', scheduleRowHtml({ day, start:'08:00', end:'09:00', capacity:10 }));
    group.open = true;
    refreshScheduleDayCount(group);
  }
  if (action === 'collapse-programming' || action === 'expand-programming') {
    const body = app.querySelector('#schedule-programming-content');
    const hideButton = app.querySelector('[data-action="collapse-programming"]');
    const showButton = app.querySelector('[data-action="expand-programming"]');
    const collapsed = action === 'collapse-programming';
    if (body) body.hidden = collapsed;
    if (hideButton) hideButton.hidden = collapsed;
    if (showButton) showButton.hidden = !collapsed;
    return;
  }
  if (action === 'add-poll-option') {
    const editor = app.querySelector('#poll-options-editor');
    if (!editor) return;
    if (editor.querySelectorAll('[data-poll-option-row]').length >= 8) { toast('La encuesta admite hasta 8 respuestas.'); return; }
    editor.insertAdjacentHTML('beforeend', pollOptionRowHtml());
    return;
  }
  if (action === 'remove-poll-option') {
    button.closest('[data-poll-option-row]')?.remove();
    return;
  }
  if (action === 'add-poll-scheduled-turn') {
    const select = app.querySelector('#poll-schedule-source');
    const turn = state.catalog.turns?.[Number(select?.value)];
    const editor = app.querySelector('#poll-options-editor');
    if (!turn || !editor) { toast('Elegí un horario de la programación.'); return; }
    if (editor.querySelectorAll('[data-poll-option-row]').length >= 8) { toast('La encuesta admite hasta 8 respuestas.'); return; }
    editor.insertAdjacentHTML('beforeend', pollOptionRowHtml(turn));
    return;
  }
  if (action === 'remove-schedule-row') {
    const row = button.closest('[data-schedule-row]');
    const group = row?.closest('[data-schedule-day-group]');
    row?.remove();
    refreshScheduleDayCount(group);
  }
  if (action === 'save-schedule') {
    const turns = [...document.querySelectorAll('[data-schedule-row]')].map((row, index) => ({
      id: row.dataset.turnId || `turn-${Date.now()}-${index}`,
      day: row.querySelector('.schedule-day').value,
      start: row.querySelector('.schedule-start').value,
      end: row.querySelector('.schedule-end').value,
      discipline: row.querySelector('.schedule-discipline').value.trim(),
      instructor: row.querySelector('.schedule-instructor').value.trim(),
      capacity: Number(row.querySelector('.schedule-capacity').value) || 10,
      enrolled: row.dataset.turnId ? state.clients.filter(client => isActiveClient(client) && Array.isArray(client.assignedTurnIds) && client.assignedTurnIds.includes(row.dataset.turnId)).length : 0,
      waitlist: row.dataset.waitlist !== 'false',
    }));
    const allowOverlaps = document.querySelector('#allow-overlaps').checked;
    const seenIds = new Set();
    const seenExactTurns = new Set();
    for (const turn of turns) {
      if (!turn.id || seenIds.has(turn.id)) {
        toast('Hay identificadores de turno repetidos. Revisá la configuración antes de publicar.');
        return;
      }
      seenIds.add(turn.id);
      if (!turn.start || !turn.end || turn.start >= turn.end || !turn.discipline) {
        toast('Completá un horario válido y la disciplina de cada turno.');
        return;
      }
      const exactKey = [turn.day, turn.start, turn.end, turn.discipline.toLocaleLowerCase('es-AR'), turn.instructor.toLocaleLowerCase('es-AR')].join('|');
      if (seenExactTurns.has(exactKey)) {
        toast(`El turno ${turn.day} ${turn.start}–${turn.end} · ${turn.discipline} está duplicado. Quitá el duplicado antes de publicar.`);
        return;
      }
      seenExactTurns.add(exactKey);
      if (turn.capacity < turn.enrolled) {
        toast(`El cupo de ${turn.day} ${turn.start}–${turn.end} no puede ser menor que los clientes asignados (${turn.enrolled}).`);
        return;
      }
      const existing = state.catalog.turns.find(item => item.id === turn.id);
      if (turn.enrolled > 0 && existing && (existing.day !== turn.day || existing.start !== turn.start || existing.end !== turn.end || existing.discipline !== turn.discipline)) {
        toast(`El turno ${turn.day} ${turn.start}–${turn.end} tiene clientes asignados. No cambies día, hora o disciplina hasta reasignarlos.`);
        return;
      }
    }
    const nextTurnIds = new Set(turns.map(turn => turn.id));
    const assignedTurnIds = new Set(state.clients.filter(client => isActiveClient(client) && Array.isArray(client.assignedTurnIds)).flatMap(client => client.assignedTurnIds));
    const removedAssignedTurn = state.catalog.turns.find(turn => assignedTurnIds.has(turn.id) && !nextTurnIds.has(turn.id));
    if (removedAssignedTurn) {
      toast(`No podés quitar ${removedAssignedTurn.day} ${removedAssignedTurn.start}–${removedAssignedTurn.end}: tiene clientes asignados.`);
      return;
    }
    if (!allowOverlaps) {
      for (const day of ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo']) {
        const sameDay = turns.filter(turn => turn.day === day).sort((x,y) => x.start.localeCompare(y.start));
        for (let i=1;i<sameDay.length;i++) if (sameDay[i].start < sameDay[i-1].end) {
          toast(`Hay horarios superpuestos el día ${day}. Activá la opción para permitirlos.`);
          return;
        }
      }
    }
    const saveButton = button;
    saveButton.disabled = true;
    try {
      await saveGymSchedule({ gymId: membership.gymId, turns, allowScheduleOverlaps: allowOverlaps, gymName: document.querySelector('#catalog-name').value, published: document.querySelector('#catalog-published').checked, clientRegistrationEnabled: true });
      toast('Horarios y catálogo publicados.');
      await render();
    } catch (error) {
      toast(error?.message || 'No se pudieron guardar los horarios y la publicación del catálogo.');
    } finally {
      if (saveButton.isConnected) saveButton.disabled = false;
    }
    return;
  }

  if (action === 'create-schedule-poll') {
    const button = app.querySelector('[data-action="create-schedule-poll"]');
    const optionRows = [...app.querySelectorAll('[data-poll-option-row]')];
    if (optionRows.length < 2 || optionRows.length > 8) { toast('Agregá entre 2 y 8 respuestas.'); return; }
    const options = optionRows.map(row => {
      const day = row.querySelector('.poll-option-day').value;
      const start = row.querySelector('.poll-option-start').value;
      const end = row.querySelector('.poll-option-end').value;
      const course = row.querySelector('.poll-option-course').value.trim();
      const instructor = row.querySelector('.poll-option-instructor').value.trim();
      if (!start || !end || start >= end || !course || !instructor) return '';
      return `${day} · ${start}–${end} · ${course} · Profesor: ${instructor}`;
    });
    if (options.some(option => !option)) { toast('Completá día, horario, curso y profesor de cada respuesta.'); return; }
    if (new Set(options.map(option => option.toLocaleLowerCase('es-AR'))).size !== options.length) { toast('Hay respuestas de horario repetidas.'); return; }
    button.disabled = true;
    try {
      await createSchedulePoll({ gymId: membership.gymId, actorUid: user.uid, title: document.querySelector('#poll-title').value, options, closesAt: document.querySelector('#poll-closes-at').value, allowMultiple: document.querySelector('#poll-multiple').checked });
      toast('Encuesta publicada. Los clientes elegibles ya pueden votar.');
      await render();
    } catch (error) { toast(error?.message || 'No se pudo publicar la encuesta. Revisá las reglas de Firestore.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'close-schedule-poll') {
    button.disabled = true;
    try { await closeSchedulePoll({ gymId: membership.gymId, pollId: button.dataset.id }); toast('Encuesta cerrada.'); await render(); }
    catch (error) { toast(error?.message || 'No se pudo cerrar la encuesta.'); }
    finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'save-gym') { await updateGymProfile(membership.gymId, { name: document.querySelector('#gym-name').value.trim(), absenceNoticeHours: Number(document.querySelector('#absence-hours').value) }); toast('Configuración guardada.'); render(); }
  if (button.dataset.close !== undefined) modal.close();
});
render();
