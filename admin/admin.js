import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { ADMIN_FIREBASE_CONFIG } from './firebase-config.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-functions.js';

// TusAPP Admin autentica en Punto Electro. El navegador no lee ni escribe
// directamente en GimAPP; usa funciones protegidas que exponen solo ID, nombre,
// plan actual y la operación administrativa de cambio de plan.
const app = initializeApp(ADMIN_FIREBASE_CONFIG, 'tusapp-admin-portal');
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, 'us-central1');
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const loginPanel = document.getElementById('login-panel');
const dashboardPanel = document.getElementById('dashboard-panel');
const loginButton = document.getElementById('login-button');
const emailLoginForm = document.getElementById('email-login-form');
const emailLoginButton = document.getElementById('email-login-button');
const logoutButton = document.getElementById('logout-button');
const planForm = document.getElementById('gym-plan-form');
const planSubmitButton = document.getElementById('gym-plan-submit');
const refreshGymListButton = document.getElementById('refresh-gym-list');
const gymSelect = document.getElementById('gym-plan-id');
const planFeedback = document.getElementById('gym-plan-feedback');
const planRequestsList = document.getElementById('plan-requests-list');
const refreshPlanRequestsButton = document.getElementById('refresh-plan-requests');
const planRequestsFeedback = document.getElementById('plan-requests-feedback');
const feedback = document.getElementById('feedback');
const dashboardFeedback = document.getElementById('dashboard-feedback');
const welcome = document.getElementById('admin-welcome');

function showFeedback(message) {
  feedback.textContent = message;
}

function showLogin(message = '') {
  loginPanel.hidden = false;
  dashboardPanel.hidden = true;
  if (message) showFeedback(message);
}

async function loadGymList() {
  refreshGymListButton.disabled = true;
  planFeedback.textContent = 'Cargando gimnasios…';
  try {
    const listGimappGyms = httpsCallable(functions, 'listGimappGyms');
    const result = await listGimappGyms();
    const gyms = result.data.gyms || [];
    gymSelect.replaceChildren(new Option('Seleccioná un gimnasio', ''));
    for (const gym of gyms) {
      const option = new Option(`${gym.name} · ${gym.plan.toUpperCase()} · ${gym.gymId}`, gym.gymId);
      gymSelect.add(option);
    }
    planFeedback.textContent = gyms.length
      ? `Se cargaron ${gyms.length} gimnasios. Se muestran hasta 200 por consulta.`
      : 'No se encontraron gimnasios en GimAPP.';
  } catch {
    gymSelect.replaceChildren(new Option('No se pudo cargar la lista', ''));
    planFeedback.textContent = 'No se pudo cargar la lista. Revisá el acceso del servidor a GimAPP.';
  } finally {
    refreshGymListButton.disabled = false;
  }
}

async function loadPlanRequests() {
  refreshPlanRequestsButton.disabled = true;
  planRequestsList.replaceChildren();
  planRequestsFeedback.textContent = 'Cargando solicitudes…';
  try {
    const listPlanRequests = httpsCallable(functions, 'listPlanRequests');
    const result = await listPlanRequests();
    const requests = result.data.requests || [];
    if (!requests.length) {
      const empty = document.createElement('p');
      empty.className = 'plan-request-empty';
      empty.textContent = 'No hay solicitudes pendientes de revisión.';
      planRequestsList.append(empty);
    } else {
      for (const request of requests) {
        const card = document.createElement('article');
        card.className = 'plan-request-card';
        const title = document.createElement('h3');
        title.textContent = `${request.gymName} · ${String(request.requestedPlan || '').toUpperCase()}`;
        const details = document.createElement('p');
        details.textContent = `Gimnasio ID: ${request.gymId} · Plan actual: ${String(request.currentPlan || '').toUpperCase()}`;
        const status = document.createElement('p');
        status.className = 'plan-request-card-status';
        status.textContent = request.status === 'reviewing' ? 'En revisión' : 'Pendiente';
        const created = document.createElement('p');
        created.className = 'plan-request-card-date';
        created.textContent = request.createdAt ? new Date(request.createdAt).toLocaleString('es-AR') : 'Fecha no disponible';
        card.append(title, details, status, created);
        if (['pending', 'reviewing'].includes(request.status)) {
          const actions = document.createElement('div');
          actions.className = 'plan-request-card-actions';
          const approve = document.createElement('button');
          approve.type = 'button';
          approve.className = 'button button-primary';
          approve.textContent = request.status === 'reviewing' ? 'Reintentar aprobación' : 'Aprobar';
          approve.dataset.reviewPlanRequest = 'true';
          approve.dataset.decision = 'approved';
          approve.dataset.gymId = request.gymId;
          approve.dataset.requestId = request.requestId;
          const reject = document.createElement('button');
          reject.type = 'button';
          reject.className = 'button button-secondary';
          reject.textContent = 'Rechazar';
          reject.dataset.reviewPlanRequest = 'true';
          reject.dataset.decision = 'rejected';
          reject.dataset.gymId = request.gymId;
          reject.dataset.requestId = request.requestId;
          actions.append(approve, reject);
          card.append(actions);
        }
        planRequestsList.append(card);
      }
    }
    planRequestsFeedback.textContent = requests.length
      ? `Hay ${requests.filter(item => item.status === 'pending').length} solicitud(es) pendientes.`
      : 'Lista actualizada.';
  } catch {
    planRequestsFeedback.textContent = 'No se pudieron cargar las solicitudes. Revisá la función de servidor y el acceso a GimAPP.';
  } finally {
    refreshPlanRequestsButton.disabled = false;
  }
}

function showDashboard(user, adminData) {
  loginPanel.hidden = true;
  dashboardPanel.hidden = false;
  welcome.textContent = adminData.displayName
    ? `Sesión autorizada: ${adminData.displayName}`
    : `Sesión autorizada: ${user.email || 'administrador'}`;
}

function getLoginErrorMessage(error) {
  if (error.code === 'auth/account-exists-with-different-credential') {
    return 'Este correo ya tiene otra forma de acceso. Probá con correo y contraseña.';
  }
  if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email'].includes(error.code)) {
    return 'Correo o contraseña incorrectos.';
  }
  if (error.code === 'auth/too-many-requests') {
    return 'Firebase bloqueó temporalmente los intentos. Esperá un rato y volvé a probar.';
  }
  return 'No se pudo iniciar sesión. Revisá los datos y la configuración de Firebase.';
}

async function verifyPlatformAdmin(user) {
  const adminRef = doc(db, 'platformAdmins', user.uid);
  const adminSnapshot = await getDoc(adminRef);
  if (!adminSnapshot.exists() || adminSnapshot.data().enabled !== true) {
    throw new Error('La cuenta inició sesión, pero todavía no está habilitada como administradora de TusAPP.');
  }
  return adminSnapshot.data();
}

loginButton.addEventListener('click', async () => {
  loginButton.disabled = true;
  showFeedback('Abriendo el acceso de Google…');
  try {
    await signInWithPopup(auth, provider);
    showFeedback('Sesión iniciada. Comprobando permisos…');
  } catch (error) {
    showLogin(getLoginErrorMessage(error));
  } finally {
    loginButton.disabled = false;
  }
});

emailLoginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const email = document.getElementById('admin-email').value.trim();
  const password = document.getElementById('admin-password').value;
  emailLoginButton.disabled = true;
  showFeedback('Verificando la cuenta…');
  try {
    await signInWithEmailAndPassword(auth, email, password);
    showFeedback('Sesión iniciada. Comprobando permisos…');
  } catch (error) {
    showLogin(getLoginErrorMessage(error));
  } finally {
    emailLoginButton.disabled = false;
  }
});

refreshGymListButton.addEventListener('click', loadGymList);
refreshPlanRequestsButton.addEventListener('click', loadPlanRequests);

planRequestsList.addEventListener('click', async event => {
  const button = event.target.closest('[data-review-plan-request]');
  if (!button) return;
  const decision = button.dataset.decision;
  const gymId = button.dataset.gymId;
  const requestId = button.dataset.requestId;
  let rejectionReason = '';
  if (decision === 'rejected') {
    const reason = window.prompt('Motivo del rechazo (opcional):');
    if (reason === null) return;
    rejectionReason = reason.trim().slice(0, 500);
  }
  const actionLabel = decision === 'approved' ? 'aprobar' : 'rechazar';
  if (!window.confirm(`¿${actionLabel.charAt(0).toUpperCase() + actionLabel.slice(1)} la solicitud de ${gymId}?`)) return;
  button.disabled = true;
  planRequestsFeedback.textContent = 'Procesando revisión…';
  try {
    const reviewPlanRequest = httpsCallable(functions, 'reviewPlanRequest');
    await reviewPlanRequest({ gymId, requestId, decision, rejectionReason });
    await Promise.all([loadPlanRequests(), loadGymList()]);
    planRequestsFeedback.textContent = decision === 'approved'
      ? 'Solicitud aprobada y plan sincronizado.'
      : 'Solicitud rechazada.';
  } catch (error) {
    planRequestsFeedback.textContent = error.code === 'functions/failed-precondition'
      ? 'La solicitud ya fue revisada o está siendo procesada.'
      : 'No se pudo completar la revisión. Revisá la auditoría antes de reintentar.';
    await loadPlanRequests();
  } finally {
    if (button.isConnected) button.disabled = false;
  }
});

planForm.addEventListener('submit', async event => {
  event.preventDefault();
  const gymId = gymSelect.value.trim();
  const plan = document.getElementById('gym-plan-value').value;
  const gymLabel = gymSelect.options[gymSelect.selectedIndex]?.text || gymId;
  if (!window.confirm(`¿Cambiar el plan de ${gymLabel} a ${plan.toUpperCase()}?`)) return;
  planSubmitButton.disabled = true;
  planFeedback.textContent = 'Verificando permisos y actualizando el plan…';
  try {
    const setGymPlan = httpsCallable(functions, 'setGymPlan');
    const result = await setGymPlan({ gymId, plan });
    const data = result.data;
    planForm.reset();
    await loadGymList();
    await loadPlanRequests();
    planFeedback.textContent = `Gimnasio ${data.gymId}: ${data.previousPlan} → ${data.plan}. Cambio registrado.`;
  } catch (error) {
    if (error.code === 'functions/permission-denied') {
      planFeedback.textContent = 'Tu cuenta no tiene permiso para administrar planes.';
    } else if (error.code === 'functions/not-found') {
      planFeedback.textContent = 'No se encontró el gimnasio. Revisá el ID.';
    } else if (error.code === 'functions/unauthenticated') {
      planFeedback.textContent = 'La sesión venció. Volvé a ingresar.';
    } else {
      planFeedback.textContent = 'No se pudo actualizar el plan. Revisá el estado y el registro de auditoría antes de reintentar.';
    }
  } finally {
    planSubmitButton.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  dashboardFeedback.textContent = '';
  await signOut(auth);
  showLogin('Sesión cerrada.');
});

onAuthStateChanged(auth, async user => {
  if (!user) {
    showLogin();
    return;
  }
  try {
    const adminData = await verifyPlatformAdmin(user);
    showDashboard(user, adminData);
    await loadGymList();
    await loadPlanRequests();
  } catch {
    await signOut(auth).catch(() => undefined);
    showLogin('Esta cuenta no está habilitada como administradora de TusAPP.');
  }
});
