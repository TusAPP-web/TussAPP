import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import { ADMIN_FIREBASE_CONFIG } from '../admin/firebase-config.js';

// TusAPP user identity currently uses the existing Punto Electro Firebase Auth project.
// This page does not grant admin rights or alter GimAPP's separate Firebase membership.
const app = initializeApp(ADMIN_FIREBASE_CONFIG, 'tusapp-public-account');
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const authCard = document.getElementById('auth-card');
const signedInCard = document.getElementById('signed-in-card');
const googleButton = document.getElementById('google-login');
const emailForm = document.getElementById('email-form');
const emailSubmit = document.getElementById('email-submit');
const loginMode = document.getElementById('mode-login');
const registerMode = document.getElementById('mode-register');
const forgotButton = document.getElementById('forgot-password');
const feedback = document.getElementById('feedback');
const signedFeedback = document.getElementById('signed-feedback');
const logoutButton = document.getElementById('logout-button');
const userSummary = document.getElementById('user-summary');
let mode = 'login';
let busy = false;

function setFeedback(message) { feedback.textContent = message; }
function setBusy(value) {
  busy = value;
  googleButton.disabled = value;
  emailSubmit.disabled = value;
  forgotButton.disabled = value;
  loginMode.disabled = value;
  registerMode.disabled = value;
}
function updateMode(nextMode) {
  mode = nextMode;
  const registering = mode === 'register';
  loginMode.classList.toggle('active', !registering);
  registerMode.classList.toggle('active', registering);
  loginMode.setAttribute('aria-pressed', String(!registering));
  registerMode.setAttribute('aria-pressed', String(registering));
  emailSubmit.textContent = registering ? 'Crear cuenta' : 'Ingresar';
  forgotButton.hidden = registering;
  document.getElementById('password').autocomplete = registering ? 'new-password' : 'current-password';
  setFeedback('');
}
function authError(error) {
  const code = error?.code || '';
  if (['auth/invalid-credential','auth/wrong-password','auth/user-not-found','auth/invalid-email'].includes(code)) return 'Correo o contraseña incorrectos.';
  if (code === 'auth/email-already-in-use') return 'Ese correo ya tiene una cuenta. Elegí Ingresar.';
  if (code === 'auth/weak-password') return 'La contraseña debe tener al menos 6 caracteres.';
  if (code === 'auth/too-many-requests') return 'Hubo demasiados intentos. Esperá un momento y probá de nuevo.';
  if (code === 'auth/popup-closed-by-user') return 'Se cerró la ventana de acceso antes de terminar.';
  if (code === 'auth/unauthorized-domain') return 'Este dominio todavía no está autorizado en Firebase Authentication.';
  return 'No se pudo completar el acceso. Revisá la conexión y la configuración de Firebase.';
}

loginMode.addEventListener('click', () => updateMode('login'));
registerMode.addEventListener('click', () => updateMode('register'));

googleButton.addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  setFeedback('Conectando con Google…');
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    setFeedback(authError(error));
  } finally {
    setBusy(false);
  }
});

emailForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  setBusy(true);
  setFeedback(mode === 'register' ? 'Creando tu cuenta…' : 'Ingresando…');
  try {
    if (mode === 'register') {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await sendEmailVerification(credential.user);
      setFeedback('Cuenta creada. Te enviamos un correo para verificar tu dirección.');
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    setFeedback(authError(error));
  } finally {
    setBusy(false);
  }
});

forgotButton.addEventListener('click', async () => {
  const email = document.getElementById('email').value.trim();
  if (!email) {
    setFeedback('Escribí tu correo arriba y volvé a tocar “Olvidé mi contraseña”.');
    return;
  }
  setBusy(true);
  try {
    await sendPasswordResetEmail(auth, email);
    setFeedback('Si existe una cuenta con ese correo, Firebase enviará las instrucciones para restablecer la contraseña.');
  } catch (error) {
    setFeedback(authError(error));
  } finally {
    setBusy(false);
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    await signOut(auth);
  } catch {
    signedFeedback.textContent = 'No se pudo cerrar la sesión. Volvé a intentarlo.';
  } finally {
    logoutButton.disabled = false;
  }
});

onAuthStateChanged(auth, (user) => {
  authCard.hidden = Boolean(user);
  signedInCard.hidden = !user;
  if (user) {
    userSummary.textContent = user.email
      ? `Sesión iniciada con ${user.email}.`
      : 'Sesión iniciada con tu cuenta de Google.';
    signedFeedback.textContent = user.emailVerified || user.providerData.some(p => p.providerId === 'google.com')
      ? 'Tu identidad está iniciada. Para acceder a los datos de un gimnasio, la aplicación verifica además tu membresía y permisos.'
      : 'Te recomendamos verificar el correo desde el mensaje que te enviamos.';
  }
});

updateMode('login');
