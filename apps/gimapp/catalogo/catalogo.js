import {loadPublicCatalog, registerClientWithPassword, signInClientWithPassword, loadClientPortalData, signOutClient, getCurrentClientUser} from './firebase-client.js';
import {APP_CONFIG} from '../config.js';
import {decorateHelp,showHelp} from '../panel/modulos/ayuda.js';

const panel=document.querySelector('#catalog-login'),host=document.querySelector('#catalog-forms'),privacy=document.querySelector('#privacy-dialog');
let privacyAccepted=false,portalTab='turnos',publicCatalog=null,clientSession=null,catalogLoadError='Cargando los datos publicados del gimnasio…';
const emailField=`<label class="field">Correo electrónico<input name="email" type="email" required autocomplete="email"></label>`;
const passwordField=`<label class="field password-field">Contraseña<span class="password-control"><input name="password" type="password" required autocomplete="current-password"><button class="password-toggle" type="button" data-password-toggle aria-label="Mostrar contraseña">Mostrar</button></span></label>`;
const todayLocal=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const weekdays=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
let demo={requests:[],waitlist:[],absences:[],recoveries:[],selected:[]};
function catalogStatus(){return publicCatalog?`<p class="notice" id="catalog-status">Catálogo de <b>${escapeHtml(publicCatalog.gymName||'Gimnasio')}</b>. Aquí podés consultar los horarios publicados y acceder con tu cuenta de cliente.</p>`:`<p class="notice" id="catalog-status">${escapeHtml(catalogLoadError||'No se pudo cargar el catálogo publicado.')}</p>`;}
function publicTurns(){return Array.isArray(publicCatalog?.turns)?publicCatalog.turns.map(t=>({...t,capacity:Number(t.capacity)||0,enrolled:Number(t.enrolled)||0,waitlist:Boolean(t.waitlist)})).filter(t=>t.id&&t.day&&t.start&&t.end):[];}
function scheduleOptions(){const turns=publicTurns();if(!turns.length)return '<p class="notice">El gimnasio todavía no publicó turnos disponibles. No podés seleccionar horarios hasta que el dueño publique su configuración.</p>';return `<fieldset class="schedule-options"><legend>Días y horarios que querés solicitar</legend>${weekdays.map(day=>{const dayTurns=turns.filter(t=>t.day===day);return dayTurns.length?`<div class="schedule-day"><b>${day}</b>${dayTurns.map(t=>{const vacant=Math.max(0,t.capacity-t.enrolled),canSelect=vacant>0||t.waitlist;return `<label class="schedule-option ${canSelect?'':'unavailable'}"><input type="checkbox" name="schedule" value="${escapeHtml(t.id)}" ${canSelect?'':'disabled'}><span><strong>${escapeHtml(t.start)}–${escapeHtml(t.end)} · ${escapeHtml(t.discipline)}${t.instructor?` · ${escapeHtml(t.instructor)}`:''}</strong><small>${vacant>0?`${vacant} vacante${vacant===1?'':'s'}`:t.waitlist?'Completo · permite lista de espera':'Completo · sin vacantes'}</small></span></label>`;}).join('')}</div>`:'';}).join('')}</fieldset>`;}
function authErrorMessage(error){
 const code=error?.code||'';
 if(code==='auth/invalid-credential'||code==='auth/wrong-password'||code==='auth/user-not-found')return 'El correo o la contraseña no son correctos.';
 if(code==='auth/email-already-in-use')return 'Ya existe una cuenta con ese correo. Elegí Iniciar sesión.';
 if(code==='auth/weak-password')return 'La contraseña es demasiado débil. Usá al menos 6 caracteres.';
 if(code==='auth/too-many-requests')return 'Hubo demasiados intentos. Esperá un momento y volvé a probar.';
 if(code==='auth/network-request-failed')return 'No se pudo conectar. Revisá tu conexión a internet.';
 if(code==='permission-denied'||code==='firestore/permission-denied')return 'Firebase rechazó la operación. Hay que revisar que las reglas de Firestore estén publicadas.';
 return error?.message||'No se pudo completar la operación.';
}
function show(mode='login'){
 const create=mode==='create';
 privacyAccepted=false;
 panel.classList.remove('portal-mode');
 const registrationDisabled=!APP_CONFIG.clientRegistrationEnabled||!APP_CONFIG.privacyPolicyVersion;
 const passwordMarkup=create?passwordField.replace('current-password','new-password'):passwordField;
 const identityField=create?'':'<label class="field">Correo electrónico<input name="identity" type="email" required autocomplete="username"></label>';
 const profileFields=create?`<div class="form-grid"><label class="field">Nombre<input name="first" required minlength="2"></label><label class="field">Apellido<input name="last" required minlength="2"></label></div><label class="field">Teléfono<input name="phone" type="tel" required minlength="6"></label><label class="field">Fecha de nacimiento<input name="birthDate" type="date" max="${todayLocal()}" required></label>`:'';
 const accountFields=create?`${emailField}${passwordMarkup}`:passwordMarkup;
 const registrationNotice=create&&registrationDisabled?'<p class="notice">La creación de cuentas está pausada hasta completar y publicar la política de privacidad del servicio. No se enviarán tus datos todavía.</p>':'';
 const disabledAttr=create&&registrationDisabled?'disabled':'';
 host.innerHTML=`${catalogStatus()}${registrationNotice}<h2>${create?'Crear una cuenta':'Iniciar sesión'}</h2><p class="muted small">${create?'Completá tus datos y elegí los horarios que querés solicitar. El gimnasio revisará el alta.':'Ingresá con el correo registrado en este gimnasio.'}</p><form id="client-form">${profileFields}${identityField}${accountFields}${create?${scheduleOptions()}+'<button class="button full" type="button" id="open-privacy">Leer información de privacidad y consentir</button><p class="small muted" id="privacy-state">Todavía no aceptaste el consentimiento.</p><label class="consent"><input type="checkbox" name="truthful" required><span>Declaro que la información que proporcioné es completa, correcta y actualizada.</span></label><label class="consent"><input type="checkbox" name="adult" required><span>Declaro que tengo 18 años o más. GimAPP admite por ahora solo personas adultas.</span></label>':''}<button class="button primary full" type="submit" ${disabledAttr}>${create?'Enviar solicitud de alta':'Ingresar'}</button></form><p class="form-message" aria-live="polite"></p><button class="text-link" id="mode-toggle">${create?'Ya tengo cuenta':'Crear una cuenta'} →</button>`;
 decorateHelp(host);decorateHelp(privacy);
 const form=host.querySelector('#client-form');
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!form.reportValidity())return;
  const submit=form.querySelector('[type="submit"]'),message=host.querySelector('.form-message');
  if(create&&registrationDisabled){message.textContent='El registro todavía no está habilitado.';return;}
  submit.disabled=true;message.textContent=create?'Enviando solicitud…':'Verificando acceso…';
  try{
   if(create){
    if(!publicCatalog?.gymId)throw new Error('No se pudo identificar el gimnasio de este catálogo.');
    const turnIds=[...form.querySelectorAll('input[name="schedule"]:checked')].map(input=>input.value);
    const result=await registerClientWithPassword({
     gymId:publicCatalog.gymId,
     firstName:form.elements.first.value,
     lastName:form.elements.last.value,
     phone:form.elements.phone.value,
     birthDate:form.elements.birthDate.value,
     turnIds,
     email:form.elements.email.value,
     password:form.elements.password.value,
     consented:privacyAccepted
    });
    const portalData=await loadClientPortalData({gymId:result.gymId,user:result.user});
    clientSession={user:result.user,...portalData};
    showPortal();return;
   }
   const credential=await signInClientWithPassword({email:form.elements.identity.value,password:form.elements.password.value});
   let portalData;
   try{portalData=await loadClientPortalData({gymId:publicCatalog?.gymId,user:credential.user});}
   catch(error){await signOutClient().catch(()=>undefined);throw error;}
   clientSession={user:credential.user,...portalData};
   showPortal();
  }catch(error){message.textContent=authErrorMessage(error);}
  finally{if(submit.isConnected)submit.disabled=create&&registrationDisabled;}
 });
 host.querySelector('#mode-toggle').onclick=()=>show(create?'login':'create');
 if(create)host.querySelector('#open-privacy').onclick=()=>{
  privacy.querySelector('#privacy-accept').checked=false;
  privacy.querySelector('#privacy-confirm').disabled=true;
  privacy.showModal();
 };
 host.querySelector('[data-password-toggle]').addEventListener('click',event=>{
  const input=host.querySelector('input[name="password"]'),visible=input.type==='password';
  input.type=visible?'text':'password';
  event.currentTarget.textContent=visible?'Ocultar':'Mostrar';
  event.currentTarget.setAttribute('aria-label',visible?'Ocultar contraseña':'Mostrar contraseña');
 });
}
function portalContent(){
 const turns=publicTurns();
 if(portalTab==='turnos')return `<h3>Turnos publicados</h3><p>Estos horarios y cupos proceden del catálogo publicado por el gimnasio. Las solicitudes todavía no se envían a Firebase.</p>${weekdays.map(day=>{const dayTurns=turns.filter(t=>t.day===day);return dayTurns.length?`<section class="portal-day"><h4>${day}</h4>${dayTurns.map(t=>{const vacant=Math.max(0,Number(t.capacity)-Number(t.enrolled));const full=vacant===0;return `<article class="portal-item"><div><b>${escapeHtml(t.start)}–${escapeHtml(t.end)} · ${escapeHtml(t.discipline)}${t.instructor?` · ${escapeHtml(t.instructor)}`:''}</b><small>${full?'Esta semana no hay vacantes':`Esta semana hay ${vacant} vacante${vacant===1?'':'s'}`}</small></div>${full?(t.waitlist?`<button class="button small" data-portal="waitlist" data-id="${escapeHtml(t.id)}">Anotarme en espera</button>`:'<span class="status">Completo</span>'):`<label class="portal-select"><input type="checkbox" data-select-turn="${escapeHtml(t.id)}" ${demo.selected.includes(t.id)?'checked':''}> Solicitar</label>`}</article>`;}).join('')}</section>`:'';}).join('')||'<div class="empty">El gimnasio todavía no publicó horarios.</div>'}<button class="button primary" data-portal="request">Enviar solicitud de turnos</button><p class="notice">Demostración: no se envía la solicitud. La confirmación requiere revisión del gimnasio y backend.</p>`;
 if(portalTab==='solicitudes')return `<h3>Mis solicitudes</h3>${demo.requests.length?demo.requests.map(x=>`<p class="portal-item">${escapeHtml(x.label)} <span class="status pending">Pendiente de revisión</span></p>`).join(''):'<div class="empty">No hay solicitudes en esta vista de demostración.</div>'}`;
 if(portalTab==='espera')return `<h3>Lista de espera</h3><p>Las solicitudes no vencen y quedan ordenadas por fecha de inscripción.</p>${demo.waitlist.length?[...demo.waitlist].sort((a,b)=>a.when.localeCompare(b.when)).map(x=>`<p class="portal-item">${escapeHtml(x.label)}<small>Anotación: ${new Date(x.when).toLocaleString('es-AR')}</small></p>`).join(''):'<div class="empty">Todavía no te anotaste en una lista de espera.</div>'}`;
 if(portalTab==='ausencias')return `<h3>Ausencias y recuperaciones</h3><div class="notice">Avisá con al menos ${getAbsenceNoticeHours()} horas de anticipación para conservar el derecho a solicitar recuperación. El aviso siempre libera el lugar. Si el plazo se venció, no corresponde recuperación.</div><label class="field">Turno asignado<select class="select" id="absence-turn">${turns.map(t=>`<option value="${escapeHtml(t.id)}">${escapeHtml(t.day)} ${escapeHtml(t.start)} · ${escapeHtml(t.discipline)}</option>`).join('')}</select></label><label class="field">Fecha del turno<input id="absence-date" type="date" value="${todayLocal()}"></label><label class="field">Avisar ausencia y solicitar recuperación<select class="select" id="absence-recovery"><option value="no">Solo avisar ausencia</option><option value="si">Avisar y solicitar recuperación</option></select></label><button class="button primary" data-portal="absence">Enviar aviso</button>${demo.absences.map(x=>`<p class="portal-item">Ausencia: ${escapeHtml(x.label)} · ${x.recovery?'recuperación solicitada':'sin recuperación'}<small>${x.status}</small></p>`).join('')}${demo.recoveries.map(x=>`<div class="portal-item"><div><b>Recuperación pendiente</b><small>${escapeHtml(x.label)} · disponible hasta ${escapeHtml(x.deadline)}</small></div>${x.selected?'Turno propuesto: '+escapeHtml(x.selected):`<select class="select" data-recovery-choice="${x.id}"><option value="">Elegir turno con vacante</option>${turns.filter(t=>t.capacity>t.enrolled).map(t=>`<option>${escapeHtml(t.day)} ${escapeHtml(t.start)} · ${escapeHtml(t.discipline)} (${t.capacity-t.enrolled} vacantes)</option>`).join('')}</select><button class="button small" data-portal="choose-recovery" data-id="${x.id}">Solicitar este turno</button>`}</div>`).join('')}<p class="notice">WhatsApp no está conectado y esta vista no envía avisos reales.</p>`;
 return `<h3>Pagos</h3><p>Estado de cuota: sin verificar en esta demostración.</p><div class="portal-item"><b>Mercado Pago</b><button class="button" disabled>Próximamente</button></div><p class="notice">No hay cobros conectados. Los pagos y medios electrónicos no se procesan desde esta pantalla.</p>`;
}
function showPortal(){if(!publicCatalog){alert(catalogLoadError||'No se pudo cargar el catálogo publicado.');return;}panel.classList.add('portal-mode');portalTab='turnos';paintPortal();}
function paintPortal(){host.innerHTML=`<div class="portal-head"><div><span class="status pending">HORARIOS PUBLICADOS · ACCIONES DEMO</span><h2>${escapeHtml(publicCatalog?.gymName||'Portal del cliente')}</h2></div><button class="text-link" data-portal="exit">Salir de la vista</button></div><p class="notice">Los horarios se leen de Firebase. No se inició sesión y las solicitudes, lista de espera, ausencias y recuperaciones siguen siendo una demostración temporal.</p><nav class="portal-nav">${[['turnos','Turnos'],['solicitudes','Solicitudes'],['espera','Lista de espera'],['ausencias','Ausencias / recuperación'],['pagos','Pagos']].map(([id,label])=>`<button class="button small ${portalTab===id?'primary':''}" data-tab="${id}">${label}</button>`).join('')}</nav><div class="portal-content">${portalContent()}</div>`;decorateHelp(host);}
host.addEventListener('click',e=>{
 const help=e.target.closest('[data-help]');if(help){e.preventDefault();e.stopPropagation();showHelp(help.dataset.help);return;}
 const tab=e.target.closest('[data-tab]');if(tab){portalTab=tab.dataset.tab;paintPortal();return;}
 const button=e.target.closest('[data-portal]');if(!button)return;const action=button.dataset.portal;
 if(action==='exit'){panel.classList.remove('portal-mode');show();return;}
 if(action==='waitlist'){const t=publicTurns().find(x=>x.id===button.dataset.id);if(t&&!demo.waitlist.some(x=>x.id===t.id))demo.waitlist.push({id:t.id,label:`${t.day} ${t.start} · ${t.discipline}`,when:new Date().toISOString()});portalTab='espera';paintPortal();return;}
 if(action==='request'){const selected=demo.selected.map(id=>publicTurns().find(t=>t.id===id)).filter(t=>t&&t.enrolled<t.capacity);if(selected.length)demo.requests.push({label:selected.map(t=>`${t.day} ${t.start}`).join(', ')});demo.selected=[];portalTab='solicitudes';paintPortal();return;}
 if(action==='choose-recovery'){const recovery=demo.recoveries.find(x=>x.id===button.dataset.id),choice=document.querySelector(`[data-recovery-choice="${button.dataset.id}"]`)?.value;if(!recovery||!choice){alert('Elegí una vacante para solicitar la recuperación.');return;}recovery.selected=choice;paintPortal();return;}
 if(action==='absence'){const id=document.querySelector('#absence-turn')?.value,t=publicTurns().find(x=>x.id===id),date=document.querySelector('#absence-date')?.value,wants=document.querySelector('#absence-recovery')?.value==='si';if(!t||!date){alert('Seleccioná el turno y la fecha.');return;}const start=new Date(`${date}T${t.start}:00`),hours=(start-Date.now())/3600000,eligible=hours>=getAbsenceNoticeHours(),label=`${t.day} ${t.start} · ${date}`;/* Las vacantes publicadas son de solo lectura en esta vista; el aviso no modifica Firebase. */demo.absences.push({label,recovery:wants&&eligible,status:wants&&!eligible?'Fuera del plazo; sin recuperación':'Aviso registrado en demo'});if(wants&&eligible){const end=new Date(`${date.slice(0,7)}-01T12:00:00`);end.setMonth(end.getMonth()+1);end.setDate(0);demo.recoveries.push({id:`recovery-${Date.now()}`,label,deadline:end.toLocaleDateString('es-AR')});}paintPortal();}
});
host.addEventListener('change',e=>{if(e.target.matches('[data-select-turn]')){const id=e.target.dataset.selectTurn;demo.selected=e.target.checked?[...new Set([...demo.selected,id])]:demo.selected.filter(x=>x!==id);}});
privacy.querySelector('#privacy-accept').addEventListener('change',e=>privacy.querySelector('#privacy-confirm').disabled=!e.target.checked);
privacy.querySelector('#privacy-confirm').addEventListener('click',()=>{privacyAccepted=true;privacy.close();const state=host.querySelector('#privacy-state');if(state)state.textContent='Consentimiento aceptado en esta demostración. El registro no se envía.';});
privacy.querySelector('#privacy-cancel').addEventListener('click',()=>privacy.close());privacy.querySelector('#privacy-close').addEventListener('click',()=>privacy.close());
async function initializePublicCatalog(){
 try{
  publicCatalog=await loadPublicCatalog();
  catalogLoadError='';
  const title=document.querySelector('.catalog-hero .eyebrow');
  if(title)title.textContent=`${publicCatalog.gymName||'GIMNASIO'} · CATÁLOGO`.toLocaleUpperCase('es-AR');
  document.title=`GimAPP | ${publicCatalog.gymName||'Catálogo'}`;
 }catch(error){
  publicCatalog=null;
  catalogLoadError=error?.message||'No se pudo cargar el catálogo publicado.';
  const title=document.querySelector('.catalog-hero .eyebrow');
  if(title)title.textContent='CATÁLOGO NO DISPONIBLE';
 }
}
initializePublicCatalog().finally(()=>setTimeout(()=>{panel.classList.add('show');show();},5000));
decorateHelp(document.querySelector('.catalog-hero'));document.addEventListener('click',e=>{const help=e.target.closest('[data-help]');if(help){e.preventDefault();e.stopPropagation();showHelp(help.dataset.help);}});
