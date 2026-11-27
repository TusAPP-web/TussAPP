import {loadPublicCatalog, registerClientWithPassword, signInClientWithPassword, loadClientPortalData, requestClientTurns, signOutClient, getCurrentClientUser} from './firebase-client.js';
import {APP_CONFIG} from '../config.js';
import {decorateHelp,showHelp} from '../panel/modulos/ayuda.js';

const panel=document.querySelector('#catalog-login'),host=document.querySelector('#catalog-forms'),privacy=document.querySelector('#privacy-dialog');
let privacyAccepted=false,portalTab='turnos',publicCatalog=null,clientSession=null,catalogLoadError='Cargando los datos publicados del gimnasio…';
const emailField=`<label class="field">Correo electrónico<input name="email" type="email" required autocomplete="email"></label>`;
const passwordField=`<label class="field password-field">Contraseña<span class="password-control"><input name="password" type="password" required autocomplete="current-password"><button class="password-toggle" type="button" data-password-toggle aria-label="Mostrar contraseña">Mostrar</button></span></label>`;
const todayLocal=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const weekdays=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
function catalogStatus(){return publicCatalog?`<p class="notice" id="catalog-status">Catálogo de <b>${escapeHtml(publicCatalog.gymName||'Gimnasio')}</b>. Aquí podés consultar los horarios publicados y acceder con tu cuenta de cliente.</p>`:`<p class="notice" id="catalog-status">${escapeHtml(catalogLoadError||'No se pudo cargar el catálogo publicado.')}</p>`;}
function publicTurns(){return Array.isArray(publicCatalog?.turns)?publicCatalog.turns.map(t=>({...t,capacity:Number(t.capacity)||0,enrolled:Number(t.enrolled)||0,waitlist:Boolean(t.waitlist)})).filter(t=>t.id&&t.day&&t.start&&t.end):[];}
function scheduleOptions(){
 const turns=publicTurns();
 if(!turns.length)return '<p class="notice">El gimnasio todavía no publicó turnos disponibles. No podés seleccionar horarios hasta que el dueño publique su configuración.</p>';
 return `<fieldset class="schedule-options"><legend>Días y horarios que querés solicitar</legend>${weekdays.map(day=>{
  const dayTurns=turns.filter(t=>t.day===day);
  return dayTurns.length?`<div class="schedule-day"><b>${day}</b>${dayTurns.map(t=>{
   const vacant=Math.max(0,t.capacity-t.enrolled),canSelect=vacant>0;
   return `<label class="schedule-option ${canSelect?'':'unavailable'}"><input type="checkbox" name="schedule" value="${escapeHtml(t.id)}" ${canSelect?'':'disabled'}><span><strong>${escapeHtml(t.start)}–${escapeHtml(t.end)} · ${escapeHtml(t.discipline)}${t.instructor?` · ${escapeHtml(t.instructor)}`:''}</strong><small>${vacant>0?`${vacant} vacante${vacant===1?'':'s'}`:t.waitlist?'Completo · lista de espera todavía no disponible':'Completo · sin vacantes'}</small></span></label>`;
  }).join('')}</div>`:'';
 }).join('')}</fieldset>`;
}
function authErrorMessage(error){
 const code=error?.code||'';
 if(code==='auth/invalid-credential'||code==='auth/wrong-password'||code==='auth/user-not-found')return 'El correo o la contraseña no son correctos.';
 if(code==='auth/invalid-email')return 'Ingresá un correo electrónico válido.';
 if(code==='auth/operation-not-allowed')return 'Hay que habilitar el acceso por correo y contraseña en Firebase Authentication.';
 if(code==='auth/unauthorized-domain')return 'Hay que autorizar tusapp-web.github.io en los dominios de Firebase Authentication.';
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
 const registrationDisabled=publicCatalog?.clientRegistrationEnabled!==true||publicCatalog?.clientRegistrationMode!=='test';
 const passwordMarkup=create?passwordField.replace('current-password','new-password'):passwordField;
 const identityField=create?'':'<label class="field">Correo electrónico<input name="identity" type="email" required autocomplete="username"></label>';
 const profileFields=create?`<div class="form-grid"><label class="field">Nombre<input name="first" required minlength="2"></label><label class="field">Apellido<input name="last" required minlength="2"></label></div><label class="field">Teléfono<input name="phone" type="tel" required minlength="6"></label><label class="field">Fecha de nacimiento<input name="birthDate" type="date" max="${todayLocal()}" required></label>`:'';
 const accountFields=create?`${emailField}${passwordMarkup}`:passwordMarkup;
 const registrationNotice=create&&registrationDisabled?'<p class="notice">Las altas están habilitadas únicamente en el modo de prueba de este gimnasio.</p>':create&&publicCatalog?.clientRegistrationMode==='test'?'<p class="notice">Modo de prueba activo. Usá datos ficticios: la información se guardará en Firebase y podrá verla el administrador del gimnasio.</p>':'';
 const disabledAttr='';
 const registrationExtras=create?scheduleOptions()+'<button class="button full" type="button" id="open-privacy">Leer información de privacidad y consentir</button><p class="small muted" id="privacy-state">Todavía no aceptaste el consentimiento.</p><label class="consent"><input type="checkbox" name="truthful" required><span>Declaro que la información que proporcioné es completa, correcta y actualizada.</span></label><label class="consent"><input type="checkbox" name="adult" required><span>Declaro que tengo 18 años o más. GimAPP admite por ahora solo personas adultas.</span></label>':'';
 host.innerHTML=`${catalogStatus()}${registrationNotice}<h2>${create?'Crear una cuenta':'Iniciar sesión'}</h2><p class="muted small">${create?'Completá tus datos y elegí los horarios que querés solicitar. El gimnasio revisará el alta.':'Ingresá con el correo registrado en este gimnasio.'}</p><form id="client-form">${profileFields}${identityField}${accountFields}${registrationExtras}<button class="button primary full" type="submit" ${disabledAttr}>${create?'Enviar solicitud de alta':'Ingresar'}</button></form><p class="form-message" aria-live="polite"></p><button class="text-link" id="mode-toggle">${create?'Ya tengo cuenta':'Crear una cuenta'} →</button>`;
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
  if(publicCatalog?.clientRegistrationMode==='test'){
   privacy.querySelector('h2').textContent='Aviso de prueba del catálogo';
   privacy.querySelector('.privacy-text').innerHTML='<p><b>Este gimnasio tiene el catálogo en modo de prueba.</b></p><p>Este aviso no es una política legal definitiva ni una inscripción real.</p><p>Usá exclusivamente datos ficticios. Los datos ingresados se guardarán en Firebase y podrán ser consultados por el administrador de este gimnasio para probar el flujo de alta, aprobación, clientes y turnos.</p><p>No ingreses datos personales reales, datos de pago ni información sensible.</p>';
   privacy.querySelector('.privacy-accept span').textContent='Acepto continuar con una prueba usando datos ficticios y entiendo que no es una inscripción real.';
   privacy.querySelector('#privacy-confirm').textContent='Aceptar aviso de prueba';
  }
  privacy.showModal();
 };
 host.querySelector('[data-password-toggle]').addEventListener('click',event=>{
  const input=host.querySelector('input[name="password"]'),visible=input.type==='password';
  input.type=visible?'text':'password';
  event.currentTarget.textContent=visible?'Ocultar':'Mostrar';
  event.currentTarget.setAttribute('aria-label',visible?'Ocultar contraseña':'Mostrar contraseña');
 });
}
function clientStatus(){
 const request=clientSession?.request,client=clientSession?.client;
 if(request?.status==='pending')return client?.status==='active'?'Solicitud de turnos pendiente':'Solicitud de alta pendiente';
 if(request?.status==='rejected')return 'Solicitud rechazada';
 if(client?.status==='active')return 'Alta aprobada';
 return 'Cuenta vinculada';
}
function clientTurnNames(){
 const request=clientSession?.request,client=clientSession?.client;
 const ids=request?.status!=='approved'?request?.requestedTurnIds:(client?.assignedTurnIds||request?.requestedTurnIds||[]);
 return publicTurns().filter(turn=>ids.includes(turn.id)).map(turn=>`${turn.day} ${turn.start} · ${turn.discipline}`);
}
function portalContent(){
 const turns=publicTurns(),request=clientSession?.request,client=clientSession?.client;
 if(portalTab==='turnos'){
  const active=(client?.status==='active'&&request?.status==='approved')||request?.status==='rejected';
  const assigned=new Set(client?.assignedTurnIds||[]);
  return `<h3>Horarios publicados</h3><p>Estos horarios pertenecen a <b>${escapeHtml(publicCatalog?.gymName||'este gimnasio')}</b>. La información se actualiza desde el catálogo publicado.</p>${weekdays.map(day=>{const dayTurns=turns.filter(turn=>turn.day===day);return dayTurns.length?`<section class="portal-day"><h4>${day}</h4>${dayTurns.map(turn=>{const vacant=Math.max(0,turn.capacity-turn.enrolled),isAssigned=assigned.has(turn.id),canRequest=active&&!isAssigned&&vacant>0;return `<article class="portal-item"><div><b>${escapeHtml(turn.start)}–${escapeHtml(turn.end)} · ${escapeHtml(turn.discipline)}${turn.instructor?` · ${escapeHtml(turn.instructor)}`:''}</b><small>${isAssigned?'Turno asignado':vacant>0?`Hay ${vacant} vacante${vacant===1?'':'s'}`:turn.waitlist?'Completo · lista de espera todavía no disponible':'Sin vacantes publicadas'}</small></div>${canRequest?`<label class="portal-select"><input type="checkbox" data-request-turn value="${escapeHtml(turn.id)}" ${(clientSession.selectedTurnIds||[]).includes(turn.id)?'checked':''}> Solicitar</label>`:''}</article>`}).join('')}</section>`:''}).join('')||'<div class="empty">El gimnasio todavía no publicó horarios.</div>'}${active?'<button class="button primary" data-portal="submit-turn-request">Solicitar horarios seleccionados</button><p class="muted">La solicitud queda pendiente de aprobación del gimnasio.</p>':request?.status==='pending'?'<p class="notice">Tu solicitud está pendiente de revisión. Podrás solicitar otros horarios cuando el gimnasio la apruebe.</p>':''}`;
 }
 if(portalTab==='solicitudes'){
  if(request)return `<h3>${client?.status==='active'?'Mi solicitud de turnos':'Mi solicitud de alta'}</h3><p class="status ${request.status==='approved'?'':'pending'}">${escapeHtml(clientStatus())}</p><p>Enviada: ${request.createdAt?.toDate?request.createdAt.toDate().toLocaleDateString('es-AR'):'Fecha no disponible'}</p><h4>Horarios ${request.status==='pending'?'solicitados':'asignados'}</h4>${clientTurnNames().length?clientTurnNames().map(name=>`<p class="portal-item">${escapeHtml(name)}</p>`).join(''):'<p class="muted">No se encontraron los horarios seleccionados en la publicación actual.</p>'}${request.rejectionMessage?`<p class="notice">${escapeHtml(request.rejectionMessage)}</p>`:''}<p class="muted">El gimnasio revisa la solicitud y confirma los cambios.</p>`;
  if(client)return `<h3>Mi inscripción</h3><p class="status">${escapeHtml(clientStatus())}</p><p>Tu cuenta está vinculada a este gimnasio.</p><h4>Turnos asignados</h4>${clientTurnNames().map(name=>`<p class="portal-item">${escapeHtml(name)}</p>`).join('')||'<p class="muted">Todavía no hay turnos asignados.</p>'}`;
  return '<div class="empty">No hay solicitudes asociadas a esta cuenta.</div>';
 }
 return '<div class="empty">Esta sección no está habilitada todavía.</div>';
}
function showPortal(){
 if(!publicCatalog||!clientSession){show('login');return;}
 panel.classList.add('portal-mode');portalTab='turnos';paintPortal();
}
function paintPortal(){
 const email=clientSession?.user?.email||'Cuenta de cliente';
 const verificationNotice=clientSession?.user?.email&&!clientSession.user.emailVerified?'<p class="notice">Te enviamos un correo para verificar tu dirección. Revisá también la carpeta de correo no deseado.</p>':'';
 host.innerHTML=`${verificationNotice}<div class="portal-head"><div><span class="status pending">${escapeHtml(clientStatus())}</span><h2>${escapeHtml(publicCatalog?.gymName||'Portal del cliente')}</h2><p class="muted">${escapeHtml(email)}</p></div><button class="text-link" data-portal="exit">Cerrar sesión</button></div><nav class="portal-nav">${[['turnos','Horarios'],['solicitudes','Mi solicitud']].map(([id,label])=>`<button class="button small ${portalTab===id?'primary':''}" data-tab="${id}">${label}</button>`).join('')}</nav><div class="portal-content">${portalContent()}</div>`;
 decorateHelp(host);
}
host.addEventListener('click',async event=>{
 const help=event.target.closest('[data-help]');if(help){event.preventDefault();event.stopPropagation();showHelp(help.dataset.help);return;}
 const tab=event.target.closest('[data-tab]');if(tab){portalTab=tab.dataset.tab;paintPortal();return;}
 const button=event.target.closest('[data-portal]');if(!button)return;
 if(button.dataset.portal==='exit'){
  await signOutClient().catch(()=>undefined);
  clientSession=null;panel.classList.remove('portal-mode');show();return;
 }
 if(button.dataset.portal==='submit-turn-request'){
  const selected=clientSession?.selectedTurnIds||[];
  if(!selected.length){alert('Seleccioná al menos un horario nuevo.');return;}
  button.disabled=true;
  try{
   await requestClientTurns({gymId:publicCatalog.gymId,user:clientSession.user,turnIds:selected});
   const portalData=await loadClientPortalData({gymId:publicCatalog.gymId,user:clientSession.user});
   clientSession={...clientSession,...portalData,selectedTurnIds:[]};
   portalTab='solicitudes';paintPortal();
  }catch(error){alert(authErrorMessage(error));}
  finally{if(button.isConnected)button.disabled=false;}
  return;
 }
});
host.addEventListener('change',event=>{
 const input=event.target.closest('[data-request-turn]');
 if(!input||!clientSession)return;
 const selected=clientSession.selectedTurnIds||[];
 clientSession.selectedTurnIds=input.checked?[...new Set([...selected,input.value])]:selected.filter(id=>id!==input.value);
});
privacy.querySelector('#privacy-accept').addEventListener('change',e=>privacy.querySelector('#privacy-confirm').disabled=!e.target.checked);
privacy.querySelector('#privacy-confirm').addEventListener('click',()=>{privacyAccepted=true;privacy.close();const state=host.querySelector('#privacy-state');if(state)state.textContent=publicCatalog?.clientRegistrationMode==='test'?'Aviso de prueba aceptado.':'Consentimiento aceptado para este formulario.';});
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
initializePublicCatalog().finally(async()=>{
 panel.classList.add('show');
 if(publicCatalog){
  try{
   const user=await getCurrentClientUser();
   if(user){
    try{
     clientSession={user,...await loadClientPortalData({gymId:publicCatalog.gymId,user})};
     showPortal();return;
    }catch(error){clientSession=null;}
   }
  }catch(error){clientSession=null;}
 }
 show();
});
decorateHelp(document.querySelector('.catalog-hero'));document.addEventListener('click',e=>{const help=e.target.closest('[data-help]');if(help){e.preventDefault();e.stopPropagation();showHelp(help.dataset.help);}});
