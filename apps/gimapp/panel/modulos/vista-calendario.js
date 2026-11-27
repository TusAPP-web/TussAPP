const WEEKDAYS = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
const SHORT = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
let activeKey = '';
let preferences = { days:[0,1,2,3,4,5,6], onlyWithTurns:false };
let settingsOpen = false;
const boundApps = new WeakSet();

function loadPreferences(key) {
  if (key === activeKey) return;
  activeKey = key;
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    const days = Array.isArray(saved?.days) ? [...new Set(saved.days.filter(day => Number.isInteger(day) && day >= 0 && day <= 6))] : [0,1,2,3,4,5,6];
    preferences = { days: days.length ? days : [0,1,2,3,4,5,6], onlyWithTurns: saved?.onlyWithTurns === true };
  } catch {
    preferences = { days:[0,1,2,3,4,5,6], onlyWithTurns:false };
  }
}
function savePreferences() {
  try { localStorage.setItem(activeKey, JSON.stringify(preferences)); } catch {}
}

export function calendarViewHtml({ month, turns, dateKey, esc, gymId, userId }) {
  const key = `gimapp-calendar-view-v1:${gymId}:${userId}`;
  loadPreferences(key);
  const scheduledDays = new Set(turns.map(turn => WEEKDAYS.indexOf(turn.day)).filter(day => day >= 0));
  const visibleDays = WEEKDAYS.map((name, index) => ({ name, index, short:SHORT[index] }))
    .filter(day => preferences.days.includes(day.index) && (!preferences.onlyWithTurns || scheduledDays.has(day.index)));
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());
  const cells = Array.from({ length:42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    if (!visibleDays.some(day => day.index === date.getDay())) return '';
    const dayTurns = turns.filter(turn => turn.day === WEEKDAYS[date.getDay()]);
    return `<button class="calendar-cell ${date.getMonth() !== month.getMonth() ? 'outside' : ''}" data-date="${dateKey(date)}"><span class="day-number">${date.getDate()}</span><span class="day-turn-count">${dayTurns.length} ${dayTurns.length === 1 ? 'turno' : 'turnos'}</span>${dayTurns.slice(0,3).map(turn => `<span class="turn-chip">${esc(turn.start)} · ${esc(turn.discipline)}</span>`).join('')}</button>`;
  }).join('');
  const settings = `<details class="calendar-day-settings" ${settingsOpen ? 'open' : ''}><summary class="button small">Días visibles</summary><div class="calendar-settings-panel"><label class="calendar-only-turns"><input type="checkbox" class="calendar-only-turn-days" ${preferences.onlyWithTurns ? 'checked' : ''}> Solo días con turnos</label><div class="calendar-day-options">${WEEKDAYS.map((day,index) => `<label><input type="checkbox" class="calendar-day-choice" value="${index}" ${preferences.days.includes(index) ? 'checked' : ''}> ${day}</label>`).join('')}</div><p class="small muted">Elegí qué días mostrar. Si mostrás menos días, cada columna será más amplia.</p></div></details>`;
  const monthLabel = new Intl.DateTimeFormat('es-AR', { month:'long', year:'numeric' }).format(month);
  const columns = Math.max(1, visibleDays.length);
  return `<section class="card calendar-card"><div class="card-head"><h2>Calendario</h2><div class="calendar-card-actions">${settings}<button class="button small" data-action="today">Hoy</button></div></div><div class="calendar-toolbar"><button class="button small" data-action="prev-month" aria-label="Mes anterior">‹</button><strong>${monthLabel}</strong><button class="button small" data-action="next-month" aria-label="Mes siguiente">›</button></div><div class="calendar-grid" style="--calendar-columns:${columns}">${visibleDays.map(day => `<div class="calendar-dayname">${day.short}</div>`).join('')}${cells}</div>${visibleDays.length ? '' : '<p class="small muted calendar-empty-days">No hay días seleccionados para mostrar. Abrí «Días visibles» y elegí al menos uno.</p>'}</section>`;
}

export function bindCalendarSettings(app, gymId, userId, rerender, toast) {
  if (boundApps.has(app)) return;
  boundApps.add(app);
  app.addEventListener('change', event => {
    const target = event.target;
    if (!target.matches('.calendar-day-choice, .calendar-only-turn-days')) return;
    loadPreferences(`gimapp-calendar-view-v1:${gymId}:${userId}`);
    if (target.matches('.calendar-only-turn-days')) {
      preferences.onlyWithTurns = target.checked;
    } else {
      const selected = [...app.querySelectorAll('.calendar-day-choice:checked')].map(input => Number(input.value));
      if (!selected.length) {
        target.checked = true;
        toast('Elegí al menos un día para mostrar.');
        return;
      }
      preferences.days = selected;
    }
    savePreferences();
    settingsOpen = true;
    rerender();
  });
  app.addEventListener('toggle', event => {
    if (event.target.matches('.calendar-day-settings')) settingsOpen = event.target.open;
  }, true);
}
