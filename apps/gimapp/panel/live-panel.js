// GimAPP · versión 0.1 · 3 de noviembre de 2026.
import { approveRequest, addCashEntry, assignClientToTurn, createTeamInvitation, deactivateTeamMember, getCashEntries, getGymWorkspace, getClientProfile, getPendingRequests, getPlanRequests, listTeam, rejectRequest, requestPlanChange, revokeTeamInvitation, saveAttendance, saveGymSchedule, savePublicCatalog, updateGymProfile, updateTeamMember } from './data.js?v=20261128-calendar-clients-1';

const app = document.querySelector('#app');
const nav = document.querySelector('#main-nav');
const modal = document.querySelector('#modal');
const modalContent = document.querySelector('#modal-content');
const { user } = window.GIMAPP_SESSION;
let membership = window.GIMAPP_SESSION.membership;
const weekDays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
let page = 'inicio', month = new Date(), selectedDate = new Date(), selectedClientUid = null, state = { gym: null, catalog: { turns: [] }, requests: [], planRequests: [], clients: [], clientProfile: null, cash: [], team: { members: [], invitations: [], plan: 'free' } };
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
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const initials = name => name.split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
const person = name => `<span class="person"><span class="avatar">${esc(initials(name))}</span>${esc(name)}</span>`;
function isActiveClient(client) {
  const status = String(client?.status ?? '').trim().toLocaleLowerCase('es-AR');
  return !status || ['active', 'activo', 'enabled', 'habilitado'].includes(status);
}
function effectivePlan(gym) {
  const expiry = gym?.planExpiresAt?.toDate
    ? gym.planExpiresAt.toDate().getTime()
    : gym?.planExpiresAt ? new Date(gym.planExpiresAt).getTime() : null;
  if (['pro', 'gold'].includes(gym?.plan) && expiry !== null && expiry <= Date.now()) return 'free';
  return gym?.plan || 'free';
}
function hasPaidPlan(gym) {
  return ['pro', 'gold'].includes(effectivePlan(gym));
}
function can(permission) {
  if (membership.role === 'owner') return true;
  if (membership.permissions && typeof membership.permissions === 'object') {
    const goldOnly = ['approveRequests', 'manageSchedule', 'manageClients', 'manageCatalog'];
    if (goldOnly.includes(permission) && effectivePlan(state.gym) !== 'gold') return false;
    return membership.permissions[permission] === true;
  }
  if (membership.role === 'complete') return true;
  if (membership.role === 'intermediate') return ['viewSchedule', 'viewClients', 'viewRequests', 'takeAttendance'].includes(permission);
  if (membership.role === 'basic') return permission === 'viewSchedule';
  return false;
}
function canManageGym() { return can('manageSchedule') && can('manageCatalog'); }
function canManageAttendance() { return can('viewClients') || can('viewRequests') || can('takeAttendance'); }
function visibleTurns() {
  const turns = state.catalog.turns || [];
  if (membership.role === 'owner' || (!membership.permissions && ['complete', 'intermediate'].includes(membership.role))) return turns;
  const assigned = Array.isArray(membership.assignedTurnIds) ? membership.assignedTurnIds : [];
  return turns.filter(turn => assigned.includes(turn.id));
}

function toast(message) { const el = document.querySelector('#toast'); el.textContent = message; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2800); }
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
  const canAdmin = canManageGym();
  const [requests, cash, planRequests, team] = await Promise.all([
    (can('viewRequests') || can('approveRequests')) ? getPendingRequests(membership.gymId) : Promise.resolve([]),
    can('manageCash') && hasPaidPlan(gym) ? getCashEntries(membership.gymId) : Promise.resolve([]),
    membership.role === 'owner' ? getPlanRequests(membership.gymId) : Promise.resolve([]),
    membership.role === 'owner' ? listTeam(membership.gymId) : Promise.resolve({ members: [], invitations: [], plan: effectivePlan(gym) }),
  ]);
  const clients = Array.isArray(workspace.clients) ? workspace.clients : [];
  state = { gym, catalog, requests, clients, cash, planRequests, team };
  document.querySelectorAll('[data-gym-name]').forEach(el => { el.textContent = gym.name; });
  document.querySelectorAll('[data-plan-name]').forEach(el => { el.textContent = effectivePlan(gym) === 'free' ? 'Gratis' : effectivePlan(gym).toUpperCase(); });
  const navRules = {
    solicitudes: can('viewRequests') || can('approveRequests'),
    clientes: can('viewClients') || can('manageClients') || can('takeAttendance'),
    equipo: membership.role === 'owner',
    caja: can('manageCash'),
    planes: membership.role === 'owner',
    configuracion: canAdmin,
  };
  Object.entries(navRules).forEach(([key, visible]) => {
    const item = nav.querySelector('[data-page="' + key + '"]');
    if (item) item.hidden = !visible;
  });
  const cashNav = nav.querySelector('[data-page="caja"]');
  if (cashNav) cashNav.classList.toggle('locked', canAdmin && !hasPaidPlan(gym));
  const badge = document.querySelector('#request-badge');
  if (badge) { badge.hidden = requests.length === 0; badge.textContent = requests.length || ''; }
}

function home() {
  const first = new Date(month.getFullYear(), month.getMonth(), 1); const start = new Date(first); start.setDate(first.getDate() - first.getDay());
  const cells = Array.from({ length: 42 }, (_, index) => { const day = new Date(start); day.setDate(start.getDate() + index); const dayTurns = visibleTurns().filter(turn => turn.day === weekDays[day.getDay()]); return `<button class="calendar-cell ${day.getMonth() !== month.getMonth() ? 'outside' : ''}" data-date="${dateKey(day)}"><span class="day-number">${day.getDate()}</span><span class="day-turn-count">${dayTurns.length} turnos</span>${dayTurns.slice(0, 2).map(turn => { const enrolled = state.clients.filter(client => isActiveClient(client) && (client.assignedTurnIds || []).includes(turn.id)).length; return `<span class="turn-chip">${esc(turn.start)} · ${esc(turn.discipline)} · ${enrolled}/${Number(turn.capacity) || 0}</span>`; }).join('')}</button>`; }).join('');
  const tasks = state.requests.length ? `<section class="card home-tasks"><div class="card-head"><h2>Tareas pendientes</h2><span class="status pending">${state.requests.length} pendientes</span></div>${state.requests.map(item => `<div class="task-item"><span class="task-icon">✳</span><div><b>Solicitud de ${esc(`${item.firstName} ${item.lastName}`)}</b><p>Esperando revisión.</p><a href="#" data-page="solicitudes">Revisar →</a></div></div>`).join('')}</section>` : '';
  return `${heading('Inicio', 'Calendario y tareas que necesitan atención')}${tasks}<section class="card calendar-card"><div class="card-head"><h2>Calendario</h2><button class="button small" data-action="today">Hoy</button></div><div class="calendar-toolbar"><div class="switch"><button class="button small" data-action="prev-month">‹</button><button class="button small" data-action="next-month">›</button><strong>${new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(month)}</strong></div></div><div class="calendar-grid">${['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map(day => `<div class="calendar-dayname">${day}</div>`).join('')}${cells}</div></section>`;
}
function requestsPage() { return `${heading('Solicitudes', 'Revisá los datos y horarios antes de decidir.')}<section class="card"><div class="card-head"><h2>Altas pendientes</h2><span class="status pending">${state.requests.length} por revisar</span></div>${state.requests.length ? table(state.requests.map(item => `<tr><td>${person(`${item.firstName} ${item.lastName}`)}</td><td>${esc(item.phone)}<div class="small muted">${esc(item.email || '')}</div></td><td>${esc((item.requestedTurnIds || []).join(', '))}</td><td>${can('approveRequests') ? `<button class="button small soft" data-action="approve-request" data-id="${item.id}">Aprobar</button> <button class="button small" data-action="reject-request" data-id="${item.id}">Rechazar</button>` : '<span class="small muted">Solo administración puede resolver solicitudes.</span>'}</td></tr>`).join(''), ['Cliente', 'Contacto', 'Turnos solicitados', '']) : '<div class="empty"><strong>No hay solicitudes pendientes</strong>Cuando llegue una nueva, aparecerá aquí.</div>'}</section>`; }
function clientsPage() { const canOpenProfile = can('viewClients') || can('manageClients'); const rows = state.clients.map(client => `<tr><td><b>${esc(client.displayId || client.id)}</b></td><td>${person(`${client.firstName} ${client.lastName}`)}</td><td>${esc(client.status === 'registered' ? 'Registrado, sin turnos' : client.status || '—')}</td><td>${esc((client.assignedTurnIds || []).map(id => { const t = state.catalog.turns.find(x => x.id === id); return t ? `${t.day} ${t.start} · ${t.discipline}` : id; }).join(', ') || 'Sin turnos')}</td>${canOpenProfile ? `<td><button class="button small soft" data-action="open-client-profile" data-client-uid="${esc(client.clientUid || client.id)}">Ver ficha</button></td>` : ''}</tr>`).join(''); const headers = ['ID', 'Nombre y apellido', 'Estado', 'Turnos asignados', ...(canOpenProfile ? ['Ficha'] : [])]; return `${heading('Clientes', 'Clientes registrados y turnos asignados.')}<section class="card">${rows ? table(rows, headers) : '<div class="empty"><strong>Aún no hay clientes registrados</strong>Las nuevas cuentas aparecerán aquí automáticamente.</div>'}</section>`; }
function profileDate(value) { if (!value) return '—'; const raw = String(value); const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(raw + 'T12:00:00') : new Date(raw); return Number.isNaN(date.getTime()) ? raw : new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium' }).format(date); }
function clientProfilePage() {
  const profile = state.clientProfile;
  if (!profile?.client) return `${heading('Ficha del cliente', 'No se pudo cargar la ficha.', '<button class="button" data-page="clientes">← Volver a Clientes</button>')}<section class="card"><div class="empty"><strong>Ficha no disponible</strong>Volvé a Clientes e intentá abrirla nuevamente.</div></section>`;
  const client = profile.client;
  const fullName = `${client.firstName} ${client.lastName}`.trim();
  const assignedTurns = (client.assignedTurnIds || []).map(id => {
    const turn = state.catalog.turns.find(item => item.id === id);
    return turn ? `${turn.day} · ${turn.start}–${turn.end} · ${turn.discipline}` : id;
  });
  const history = Array.isArray(profile.attendanceHistory) ? profile.attendanceHistory : [];
  const rows = history.map(item => {
    const turnLabel = item.discipline ? `${item.discipline}${item.start ? ` · ${item.start}${item.end ? '–' + item.end : ''}` : ''}` : `Turno ${item.turnId || '—'}`;
    const label = item.status === 'present' ? 'Presente' : 'Ausente';
    return `<tr><td>${esc(profileDate(item.date))}</td><td>${esc(turnLabel)}</td><td><span class="status ${item.status === 'absent' ? 'absent' : ''}">${label}</span></td></tr>`;
  }).join('');
  const details = [
    ['Identificación', client.displayId || '—'],
    ['Estado', client.status === 'active' ? 'Activo' : client.status === 'registered' ? 'Registrado, sin turnos' : client.status || '—'],
    ['Teléfono', client.phone || '—'],
    ['Correo electrónico', client.email || '—'],
    ['Fecha de nacimiento', profileDate(client.birthDate)],
    ['Fecha de alta', profileDate(client.joinedAt)],
    ['Turnos asignados', assignedTurns.join(' / ') || 'Sin turnos asignados'],
  ];
  return `${heading(esc(fullName || 'Ficha del cliente'), 'Datos del cliente y registro de asistencias.', '<button class="button" data-page="clientes">← Volver a Clientes</button>')}
    <section class="card client-profile-card"><div class="client-profile-fields">${details.map(([label, value]) => `<div class="client-profile-field"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}</div></section>
    <section class="card client-attendance-card"><div class="card-head"><h2>Historial de asistencias</h2><span class="status">${history.length} registros</span></div>
    ${profile.attendanceAllowed ? (rows ? table(rows, ['Fecha', 'Actividad / turno', 'Asistencia']) : '<div class="empty"><strong>Sin asistencias registradas</strong>Cuando se marque presente o ausente en un turno, aparecerá aquí.</div>') : '<div class="notice">Tu permiso actual permite consultar los datos del cliente, pero no el historial de asistencias.</div>'}</section>`;
}
function turnsForDate(date) { const day = weekDays[date.getDay()]; return visibleTurns().filter(turn => turn.day === day); }
function datePage() {
  if (!hasPaidPlan(state.gym)) {
    return `${heading(new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(selectedDate), 'Gestión de turnos y asistencia incluida en Pro y Gold.', '<button class="button" data-page="inicio">← Volver</button>')}
      <section class="card locked-feature"><div class="locked-feature-icon">🔒</div><h2>Disponible en Pro y Gold</h2><p class="muted">Para pasar asistencia y administrar clientes desde el calendario, necesitás tener activo GimAPP Pro o Gold.</p><button class="button primary" data-page="planes">Conocer planes</button></section>`;
  }
  const turns = turnsForDate(selectedDate);
  return `${heading(new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(selectedDate), can('takeAttendance') ? 'Abrí un turno para pasar asistencia o agregar clientes.' : 'Horarios asignados a tu cuenta.', '<button class="button" data-page="inicio">← Volver</button>')}
    <section class="card">${turns.length ? turns.map(turn => {
      const clients = state.clients.filter(client => isActiveClient(client) && (client.assignedTurnIds || []).includes(turn.id));
      const capacity = Math.max(0, Number(turn.capacity) || 0);
      const canAssign = can('manageClients');
      return `<div class="turn-day"><div class="turn-day-button"><span class="turn-hour">${esc(turn.start)}–${esc(turn.end)}</span><span><b>${esc(turn.discipline)}</b><small>${clients.length} clientes asignados</small></span><span class="vacancy-count">${Math.max(0, capacity - clients.length)} vacantes</span></div><div class="roster">${clients.length > capacity ? `<p class="small status absent">ATENCIÓN: cupo excedido (${clients.length} / ${capacity}). No se pueden asignar más clientes hasta liberar lugares.</p>` : ''}${clients.map(client => `<div class="roster-row"><span>${person(`${client.firstName} ${client.lastName}`)}<small class="roster-id">${esc(client.displayId || client.id)}</small></span>${can('takeAttendance') ? `<button class="button small" data-action="attendance" data-client="${esc(client.clientUid || client.id)}" data-turn="${esc(turn.id)}" data-status="present">Presente</button><button class="button small danger" data-action="attendance" data-client="${client.clientUid}" data-turn="${esc(turn.id)}" data-status="absent">Ausente</button>` : '<span class="small muted">Solo consulta</span>'}</div>`).join('') || '<p class="small muted">No hay clientes asignados a este turno.</p>'}
      ${canAssign ? `<div class="modal-actions"><button class="button" data-action="open-assign-client" data-turn="${esc(turn.id)}">＋ Agregar cliente</button><button class="button" data-action="invite-client" data-turn="${esc(turn.id)}">Invitar cliente nuevo</button></div>` : ''}</div></div>`;
    }).join('') : '<div class="empty"><strong>No hay turnos asignados para este día</strong>Consultá con el dueño del gimnasio.</div>'}</section>`;
}
function cashPage() { if (!can('manageCash')) return `${heading('Caja monetaria', 'Tu cuenta no tiene permiso para consultar la Caja.')}<section class="card"><p class="muted">Consultá con el dueño del gimnasio.</p></section>`; if (!hasPaidPlan(state.gym)) return `${heading('Caja monetaria', 'Una herramienta incluida en los planes Pro y Gold.')}<section class="card locked-feature"><div class="locked-feature-icon">🔒</div><h2>Beneficio de la versión Pro</h2><p class="muted">La Caja y sus movimientos se conservan, pero para consultar o registrar movimientos necesitás tener activo GimAPP Pro o Gold.</p><button class="button primary" data-action="show-benefit" data-plan="pro" data-feature="Caja monetaria">Conocer el beneficio Pro</button></section>`; const rows = state.cash.map(entry => `<tr><td>${esc(entry.date)}</td><td>${esc(entry.category)}</td><td>${esc(entry.note || '—')}</td><td><span class="status ${entry.type === 'expense' ? 'absent' : ''}">${entry.type === 'income' ? 'Ingreso' : 'Egreso'}</span></td><td>${money.format(entry.amount)}</td></tr>`).join(''); const income = state.cash.filter(entry => entry.type === 'income').reduce((sum, entry) => sum + Number(entry.amount), 0); const expense = state.cash.filter(entry => entry.type === 'expense').reduce((sum, entry) => sum + Number(entry.amount), 0); return `${heading('Caja monetaria', 'Ingresos y egresos manuales, categorías y balance.', '<button class="button primary" data-action="new-cash">＋ Registrar movimiento</button>')}<section class="card"><div class="grid three"><div class="stat-card"><div><span class="muted small">Ingresos</span><div class="stat-value">${money.format(income)}</div></div></div><div class="stat-card"><div><span class="muted small">Egresos</span><div class="stat-value">${money.format(expense)}</div></div></div><div class="stat-card"><div><span class="muted small">Balance</span><div class="stat-value">${money.format(income - expense)}</div></div></div></div><div class="section-label">Movimientos</div>${rows ? table(rows, ['Fecha', 'Categoría', 'Detalle', 'Tipo', 'Importe']) : '<div class="empty"><strong>Sin movimientos</strong>Registrá un ingreso o egreso manual.</div>'}</section>`; }
function settingsPage() {
  if (!canManageGym()) return `${heading('Configuración', 'Tu cuenta no tiene permiso para modificar horarios o catálogo.')}<section class="card"><p class="muted">Tu rol no tiene permiso para modificar la configuración.</p></section>`;
  const turns = state.catalog.turns || [];
  const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const rows = turns.map((turn, index) => `<div class="schedule-editor-row" data-schedule-row data-turn-id="${esc(turn.id)}" data-enrolled="${Number(turn.enrolled)||0}" data-waitlist="${turn.waitlist !== false}">
    <label class="field">Día<select class="select schedule-day">${days.map(day => `<option ${turn.day === day ? 'selected' : ''}>${day}</option>`).join('')}</select></label>
    <label class="field">Desde<input class="schedule-start" type="time" value="${esc(turn.start)}"></label>
    <label class="field">Hasta<input class="schedule-end" type="time" value="${esc(turn.end)}"></label>
    <label class="field">Disciplina<input class="schedule-discipline" value="${esc(turn.discipline)}"></label>
    <label class="field">Instructor (opcional)<input class="schedule-instructor" value="${esc(turn.instructor || '')}" placeholder="Nombre del instructor"></label>
    <label class="field">Cupo<input class="schedule-capacity" type="number" min="1" value="${Number(turn.capacity) || 10}"></label>
    <button class="button small danger" type="button" data-action="remove-schedule-row">Quitar</button>
  </div>`).join('');
  return `${heading('Configuración', 'Datos del gimnasio y horarios de actividades.')}
    <section class="card">
      <div class="card-head"><h2>Datos del gimnasio</h2></div>
      <label class="field">Nombre del gimnasio<input id="gym-name" value="${esc(state.gym.name)}"></label>
      <label class="field">Plazo de aviso de ausencia (horas)<input id="absence-hours" type="number" min="0" value="${Number(state.gym.absenceNoticeHours || 12)}"></label>
      <button class="button primary" data-action="save-gym">Guardar configuración</button>
    </section>
    <section class="card" style="margin-top:16px">
      <div class="card-head"><h2>Horarios de actividades</h2></div>
      <p class="small muted">Configurá los días, horarios, disciplinas e instructores. El instructor es opcional.</p>
      <label class="consent"><input id="allow-overlaps" type="checkbox" ${state.catalog.allowScheduleOverlaps ? 'checked' : ''}><span>Permitir superposición de horarios (distintas disciplinas o instructores).</span></label>
      <div id="schedule-editor">${rows || '<p class="small muted">Todavía no hay horarios configurados.</p>'}</div>
      <button class="button" data-action="add-schedule-row">＋ Agregar horario</button>
      <div class="section-label">Publicación del catálogo</div>
      <label class="field">Nombre público<input id="catalog-name" value="${esc(state.catalog.gymName || state.gym.name)}"></label>
      <label class="consent"><input id="catalog-published" type="checkbox" ${state.catalog.published ? 'checked' : ''}><span>Publicar estos horarios para clientes.</span></label>
      <button class="button primary" data-action="save-schedule">Guardar horarios y publicar configuración</button>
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
  if (membership.role !== 'owner') return `${heading('Planes de GimAPP', 'Solo el dueño del gimnasio puede gestionar el plan.')}<section class="card"><p class="muted">Consultá con el dueño del gimnasio para conocer el plan contratado.</p></section>`;
  const currentPlan = effectivePlan(state.gym);
  const currentLabel = ({ free: 'Gratis', pro: 'Pro', gold: 'Gold' })[currentPlan] || currentPlan;
  const latest = state.planRequests[0];
  const lockedRequest = latest && ['pending', 'approved_waiting_payment'].includes(latest.status);
  const statusLabel = latest?.status === 'pending' ? 'En revisión por TusAPP'
    : latest?.status === 'approved_waiting_payment' ? 'Aprobada · pendiente de pago'
    : latest?.status === 'rejected' ? 'Solicitud anterior rechazada' : '';
  const canRequestPro = membership.role === 'owner' && currentPlan === 'free' && !lockedRequest;
  const canRequestGold = membership.role === 'owner' && currentPlan !== 'gold' && !lockedRequest;
  const grantExpiry = state.gym.planExpiresAt ? new Date(state.gym.planExpiresAt?.toDate ? state.gym.planExpiresAt.toDate() : state.gym.planExpiresAt) : null;
  const manualGrantNotice = state.gym.planSource === 'manual' && ['pro', 'gold'].includes(currentPlan)
    ? `<div class="notice">Este gimnasio tiene una habilitación gratuita de prueba${grantExpiry && !Number.isNaN(grantExpiry.getTime()) ? ' hasta el ' + esc(grantExpiry.toLocaleDateString('es-AR')) : ' permanente'}.</div>`
    : '';
  const requestButton = (plan, enabled) => enabled
    ? `<button class="button primary full" data-action="request-plan" data-plan="${plan}">Solicitar migración a ${plan === 'pro' ? 'Pro' : 'Gold'}</button>`
    : '';
  return `${heading('Planes de GimAPP', 'Elegí el plan que acompaña el crecimiento de tu gimnasio.')}
    <section class="card">
      <div class="card-head"><h2>Tu plan actual</h2><span class="status">${esc(currentLabel)}</span></div>
      <p class="muted">Las funciones de tu gimnasio se habilitan según el plan asignado por TusAPP.</p>
      ${manualGrantNotice}
      ${latest ? `<div class="notice"><b>Última solicitud:</b> ${esc(statusLabel)}. Plan solicitado: ${esc(latest.requestedPlan?.toUpperCase() || '—')}.${latest.status === 'approved_waiting_payment' ? ' El plan no se activa hasta que se confirme el pago.' : ''}</div>` : ''}
      ${lockedRequest ? '<p class="small muted">No podés enviar otra solicitud mientras esta siga pendiente o esperando el pago.</p>' : ''}
    </section>
    <div class="grid two" style="margin-top:16px">
      <section class="card">
        <span class="eyebrow">PARA EMPEZAR</span><h2>Gratis</h2><div class="stat-value">USD 0</div>
        <p class="small muted">Sin costo y sin límite de tiempo.</p>
        <ul class="plan-list"><li>Calendario y horarios</li><li>Clientes y turnos</li><li>Solicitudes y asistencia</li><li>Catálogo básico</li><li>1 cuenta: dueño</li></ul>
        ${currentPlan === 'free' ? '<span class="status">Tu plan actual</span>' : ''}
      </section>
      <section class="card">
        <span class="eyebrow">MÁS HERRAMIENTAS</span><h2>Pro</h2><div class="stat-value">USD 5 <span class="small muted">/ mes</span></div>
        <p class="small muted">Precio promocional durante los primeros 6 meses; luego USD 10 por mes.</p>
        <ul class="plan-list"><li>Todo lo incluido en Gratis</li><li>Caja e informes</li><li>Catálogo personalizado</li><li>Varios profesionales</li><li>Hasta 3 cuentas en total</li></ul>
        ${currentPlan === 'pro' ? '<span class="status">Tu plan actual</span>' : requestButton('pro', canRequestPro)}
      </section>
      <section class="card">
        <span class="eyebrow">GESTIÓN AVANZADA</span><h2>Gold</h2><div class="stat-value">USD 7,50 <span class="small muted">/ mes</span></div>
        <p class="small muted">Precio promocional durante los primeros 6 meses; luego USD 15 por mes.</p>
        <ul class="plan-list"><li>Todo lo incluido en Pro</li><li>Usuarios internos ilimitados</li><li>Roles y permisos avanzados</li><li>Herramientas avanzadas de gestión</li></ul>
        ${currentPlan === 'gold' ? '<span class="status">Tu plan actual</span>' : requestButton('gold', canRequestGold)}
      </section>
    </div>
    <section class="card" style="margin-top:16px">
      <h2>Condiciones de precio</h2>
      <p class="small muted">Los importes se expresan como referencia en dólares. Cuando se habiliten los pagos, se cobrarán en pesos argentinos, calculados con la cotización oficial definida por TusAPP para el día del pago. Los pagos todavía no están habilitados.</p>
      ${membership.role !== 'owner' ? '<p class="small muted">Solo el dueño del gimnasio puede solicitar un cambio de plan.</p>' : ''}
    </section>`;
}
function view() {
  if (page === 'solicitudes' && !(can('viewRequests') || can('approveRequests'))) page = 'inicio';
  if (page === 'clientes' && !(can('viewClients') || can('manageClients') || can('takeAttendance'))) page = 'inicio';
  if (page === 'fecha' && !(can('viewSchedule') || can('takeAttendance'))) page = 'inicio';
  if (page === 'ficha-cliente' && !(can('viewClients') || can('manageClients'))) page = 'clientes';
  if (page === 'caja' && !can('manageCash')) page = 'inicio';
  if (page === 'configuracion' && !canManageGym()) page = 'inicio';
  if (['planes', 'equipo'].includes(page) && membership.role !== 'owner') page = 'inicio';
  return ({ inicio: home, solicitudes: requestsPage, clientes: clientsPage, 'ficha-cliente': clientProfilePage, fecha: datePage, caja: cashPage, configuracion: settingsPage, equipo: teamPage, planes: plansPage }[page] || home)();
}
async function render() { app.innerHTML = '<div class="empty"><strong>Cargando…</strong></div>'; try { await load(); if (page === 'ficha-cliente') { if (!selectedClientUid || !(can('viewClients') || can('manageClients'))) page = 'clientes'; else state.clientProfile = await getClientProfile({ gymId: membership.gymId, clientUid: selectedClientUid }); } const content = view(); nav.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.page === page)); app.innerHTML = content; } catch (error) { app.innerHTML = `<div class="empty"><strong>No se pudieron cargar los datos</strong>${esc(error.message)}</div>`; } }

function showBenefitModal(requiredPlan, feature) {
  const label = requiredPlan === 'gold' ? 'Gold' : 'Pro';
  openModal('Beneficio de la versión ' + label,
    `<p>“${esc(feature)}” es una herramienta incluida en GimAPP ${label}.</p><p class="muted">Tus datos se conservan. Para seguir consultando o utilizando esta herramienta, necesitás tener activo el plan correspondiente.</p>`,
    '<button class="button" data-close>Cerrar</button><button class="button primary" data-page="planes">Conocer planes</button>');
}
nav.addEventListener('click', event => {
  const item = event.target.closest('[data-page]');
  if (item) {
    page = item.dataset.page;
    render();
    if (page === 'caja' && !hasPaidPlan(state.gym)) showBenefitModal('pro', 'Caja monetaria');
  }
});
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action], [data-date], [data-page], [data-close]'); if (!button) return;
  if (button.dataset.page) { event.preventDefault(); if (modal.open) modal.close(); page = button.dataset.page; render(); return; }
  if (button.dataset.date) { selectedDate = new Date(`${button.dataset.date}T12:00:00`); page = 'fecha'; render(); return; }
  const action = button.dataset.action;
  if (action === 'open-client-profile') { if (!(can('viewClients') || can('manageClients'))) { toast('Tu cuenta no tiene permiso para consultar fichas de clientes.'); return; } selectedClientUid = button.dataset.clientUid; if (!selectedClientUid) { toast('No se pudo identificar al cliente.'); return; } page = 'ficha-cliente'; await render(); return; }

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
  if (action === 'approve-request') { await approveRequest({ gymId: membership.gymId, requestId: button.dataset.id, actorUid: user.uid }); toast('Solicitud aprobada.'); render(); }
  if (action === 'reject-request') { await rejectRequest({ gymId: membership.gymId, requestId: button.dataset.id, actorUid: user.uid }); toast('Solicitud rechazada.'); render(); }
  if (action === 'request-plan') {
    try {
      await requestPlanChange({ gymId: membership.gymId, requestedPlan: button.dataset.plan });
      toast('Solicitud enviada a TusAPP.');
      render();
    } catch (error) {
      toast(error?.message || 'No se pudo enviar la solicitud.');
    }
  }
  if (action === 'attendance' && !hasPaidPlan(state.gym)) { showBenefitModal('pro', 'Gestión de turnos y asistencia'); return; }
  if (action === 'attendance' && !can('takeAttendance')) { toast('Tu cuenta no tiene permiso para registrar asistencia.'); return; }
  if (action === 'attendance') { await saveAttendance({ gymId: membership.gymId, trainerUid: user.uid, clientUid: button.dataset.client, turnId: button.dataset.turn, date: dateKey(selectedDate), status: button.dataset.status }); toast('Asistencia guardada.'); }
  if (action === 'open-assign-client') {
    if (!hasPaidPlan(state.gym)) { showBenefitModal('pro', 'Agregar clientes a turnos'); return; }
    if (!can('manageClients')) { toast('Tu cuenta no tiene permiso para asignar clientes.'); return; }
    const turnId = button.dataset.turn;
    const turn = state.catalog.turns.find(item => item.id === turnId);
    const assignedCount = state.clients.filter(client => isActiveClient(client) && (client.assignedTurnIds || []).includes(turnId)).length;
    const capacity = Math.max(0, Number(turn?.capacity) || 0);
    if (assignedCount >= capacity) { toast(`Este turno está completo (${assignedCount}/${capacity}). No se asignó el cliente.`); return; }
    const available = state.clients.filter(client => isActiveClient(client) && !(client.assignedTurnIds || []).includes(turnId));
    const options = available.map(client => `<option value="${esc(client.clientUid || client.id)}">${esc(`${client.firstName} ${client.lastName}`)} · ${esc(client.displayId || client.id)}</option>`).join('');
    openModal('Agregar cliente al turno', `<p class="muted">${esc(turn?.discipline || 'Turno')} · ${esc(turn?.start || '')}–${esc(turn?.end || '')}</p>${available.length ? `<label class="field">Cliente<select class="select" id="assign-client-select" required>${options}</select></label>` : '<p>No hay clientes registrados disponibles para agregar a este turno.</p>'}`, `<button class="button" data-close>Cancelar</button>${available.length ? `<button class="button primary" data-action="assign-client-save" data-turn="${esc(turnId)}">Agregar al turno</button>` : `<button class="button primary" data-action="invite-client" data-turn="${esc(turnId)}">Invitar cliente nuevo</button>`}`);
  }
  if (action === 'assign-client-save') {
    if (!hasPaidPlan(state.gym)) { showBenefitModal('pro', 'Agregar clientes a turnos'); return; }
    try {
      const clientUid = document.querySelector('#assign-client-select')?.value;
      if (!clientUid) { toast('Seleccioná un cliente.'); return; }
      const turnId = button.dataset.turn;
      const turn = state.catalog.turns.find(item => item.id === turnId);
      const assignedCount = state.clients.filter(client => isActiveClient(client) && (client.assignedTurnIds || []).includes(turnId)).length;
      const capacity = Math.max(0, Number(turn?.capacity) || 0);
      if (assignedCount >= capacity) { toast(`Este turno está completo (${assignedCount}/${capacity}). No se asignó el cliente.`); return; }
      button.disabled = true;
      await assignClientToTurn({ gymId: membership.gymId, clientUid, turnId: button.dataset.turn });
      modal.close(); toast('Cliente agregado al turno.'); await render();
    } catch (error) { toast(error?.message || 'No se pudo agregar el cliente.'); button.disabled = false; }
  }
  if (action === 'invite-client') {
    if (!hasPaidPlan(state.gym)) { showBenefitModal('pro', 'Invitar clientes'); return; }
    if (!can('manageClients')) { toast('Tu cuenta no tiene permiso para invitar clientes.'); return; }
    if (modal.open) modal.close();
    const catalogUrl = new URL('../catalogo/index.html', window.location.href);
    catalogUrl.searchParams.set('gym', membership.gymId);
    const link = catalogUrl.toString();
    openModal('Invitar cliente nuevo', `<p>Compartí este enlace con la persona. Desde el catálogo podrá crear su cuenta, leer y aceptar la información de privacidad y registrarse en el gimnasio.</p><label class="field">Enlace del catálogo<input id="client-invite-link" readonly value="${esc(link)}"></label><p class="small muted">Después de que complete el registro, actualizá la pantalla y agregalo a este turno.</p>`, `<button class="button" data-close>Cerrar</button><button class="button primary" data-action="copy-client-invite" data-link="${esc(link)}">Copiar enlace</button>`);
  }
  if (action === 'copy-client-invite') {
    try { await navigator.clipboard.writeText(button.dataset.link); toast('Enlace del catálogo copiado.'); }
    catch { document.querySelector('#client-invite-link')?.select(); toast('Seleccioná y copiá el enlace manualmente.'); }
  }
  if (action === 'show-benefit') { showBenefitModal(button.dataset.plan || 'pro', button.dataset.feature || 'Esta herramienta'); return; }
  if (action === 'new-cash' && !hasPaidPlan(state.gym)) { showBenefitModal('pro', 'Caja monetaria'); return; }
  if (action === 'new-cash') openModal('Registrar movimiento', '<label class="field">Tipo<select id="cash-type" class="select"><option value="income">Ingreso</option><option value="expense">Egreso</option></select></label><label class="field">Importe<input id="cash-amount" type="number" min="1"></label><label class="field">Categoría<input id="cash-category"></label><label class="field">Detalle<input id="cash-note"></label><label class="field">Fecha<input id="cash-date" type="date" value="' + dateKey(new Date()) + '"></label>', '<button class="button" data-close>Cancelar</button><button class="button primary" data-action="save-cash">Guardar</button>');
  if (action === 'save-cash' && !hasPaidPlan(state.gym)) { showBenefitModal('pro', 'Caja monetaria'); return; }
  if (action === 'save-cash') { await addCashEntry({ gymId: membership.gymId, type: document.querySelector('#cash-type').value, amount: document.querySelector('#cash-amount').value, category: document.querySelector('#cash-category').value, note: document.querySelector('#cash-note').value, date: document.querySelector('#cash-date').value, actorUid: user.uid }); modal.close(); toast('Movimiento guardado.'); render(); }
  if (action === 'add-schedule-row') {
    const editor = document.querySelector('#schedule-editor');
    editor.querySelector('.muted')?.remove();
    const row = document.createElement('div');
    row.className = 'schedule-editor-row';
    row.setAttribute('data-schedule-row', '');
    row.innerHTML = `<label class="field">Día<select class="select schedule-day">${['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'].map(day => `<option>${day}</option>`).join('')}</select></label><label class="field">Desde<input class="schedule-start" type="time" value="08:00"></label><label class="field">Hasta<input class="schedule-end" type="time" value="09:00"></label><label class="field">Disciplina<input class="schedule-discipline" placeholder="Ej. Funcional"></label><label class="field">Instructor (opcional)<input class="schedule-instructor" placeholder="Nombre del instructor"></label><label class="field">Cupo<input class="schedule-capacity" type="number" min="1" value="10"></label><button class="button small danger" type="button" data-action="remove-schedule-row">Quitar</button>`;
    editor.append(row);
  }
  if (action === 'remove-schedule-row') button.closest('[data-schedule-row]')?.remove();
  if (action === 'save-schedule') {
    const turns = [...document.querySelectorAll('[data-schedule-row]')].map((row, index) => ({
      id: row.dataset.turnId || `turn-${Date.now()}-${index}`,
      day: row.querySelector('.schedule-day').value,
      start: row.querySelector('.schedule-start').value,
      end: row.querySelector('.schedule-end').value,
      discipline: row.querySelector('.schedule-discipline').value.trim(),
      instructor: row.querySelector('.schedule-instructor').value.trim(),
      capacity: Number(row.querySelector('.schedule-capacity').value) || 10,
      enrolled: Number(row.dataset.enrolled) || 0,
      waitlist: row.dataset.waitlist !== 'false',
    }));
    const allowOverlaps = document.querySelector('#allow-overlaps').checked;
    for (const turn of turns) if (!turn.start || !turn.end || turn.start >= turn.end || !turn.discipline) {
      toast('Completá un horario válido y la disciplina de cada turno.');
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
    await saveGymSchedule({ gymId: membership.gymId, turns, allowScheduleOverlaps: allowOverlaps, gymName: document.querySelector('#catalog-name').value, published: document.querySelector('#catalog-published').checked });
    toast('Horarios guardados.');
    render();
  }

  if (action === 'save-gym') { await updateGymProfile(membership.gymId, { name: document.querySelector('#gym-name').value.trim(), absenceNoticeHours: Number(document.querySelector('#absence-hours').value) }); toast('Configuración guardada.'); render(); }
  if (button.dataset.close !== undefined) modal.close();
});
render();
