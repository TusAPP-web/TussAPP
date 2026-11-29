import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { APP_CONFIG } from '../apps/gimapp/config.js';

// Etapa inicial: se reutiliza el Firebase existente solo para identidad y
// autorización. No se leen ni modifican documentos de gimnasios o clientes.
const app = initializeApp(APP_CONFIG.firebase, 'tusapp-admin-portal');
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const loginPanel = document.getElementById('login-panel');
const dashboardPanel = document.getElementById('dashboard-panel');
const loginButton = document.getElementById('login-button');
const logoutButton = document.getElementById('logout-button');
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

function showDashboard(user, adminData) {
  loginPanel.hidden = true;
  dashboardPanel.hidden = false;
  welcome.textContent = adminData.displayName
    ? `Sesión autorizada: ${adminData.displayName}`
    : `Sesión autorizada: ${user.email || 'administrador'}`;
}

async function verifyPlatformAdmin(user) {
  const adminRef = doc(db, 'platformAdmins', user.uid);
  const adminSnapshot = await getDoc(adminRef);
  if (!adminSnapshot.exists() || adminSnapshot.data().enabled !== true) {
    throw new Error('La cuenta inició sesión, pero todavía no está habilitada como administrador de TusAPP.');
  }
  return adminSnapshot.data();
}

loginButton.addEventListener('click', async () => {
  loginButton.disabled = true;
  showFeedback('Verificando acceso…');
  try {
    const credential = await signInWithPopup(auth, provider);
    const adminData = await verifyPlatformAdmin(credential.user);
    showDashboard(credential.user, adminData);
  } catch (error) {
    await signOut(auth).catch(() => undefined);
    showLogin(error.message || 'No se pudo iniciar sesión. Revisá la configuración de acceso.');
  } finally {
    loginButton.disabled = false;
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
  } catch {
    await signOut(auth).catch(() => undefined);
    showLogin('Esta cuenta no está habilitada como administradora de TusAPP.');
  }
});
