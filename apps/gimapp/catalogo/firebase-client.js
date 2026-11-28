// GimAPP · registro y acceso de clientes mediante Firebase Authentication.
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js';
import {
  browserLocalPersistence,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  getAdditionalUserInfo,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import { collection, doc, getDoc, getDocs, getFirestore, serverTimestamp, setDoc, updateDoc, Timestamp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { APP_CONFIG } from '../config.js';
import { getFirebaseServices } from '../firebase.js';

let clientServicesPromise;
async function getClientServices() {
  if (!APP_CONFIG.firebaseConfigured) throw new Error('Firebase todavía no está configurado.');
  if (!clientServicesPromise) {
    const app = getApps().find(item => item.name === 'GimAPPClient')
      || initializeApp(APP_CONFIG.firebase, 'GimAPPClient');
    const auth = getAuth(app);
    clientServicesPromise = setPersistence(auth, browserLocalPersistence)
      .then(() => ({ auth, db: getFirestore(app) }));
  }
  return clientServicesPromise;
}

function text(value) { return String(value || '').trim().replace(/\\s+/g, ' '); }
function googleProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}
export function catalogGymId() { return new URLSearchParams(window.location.search).get('gym') || ''; }

function validateClientProfile({ firstName, lastName, phone, birthDate, turnIds, email, consented }) {
  if (text(firstName).length < 2 || text(lastName).length < 2 || text(phone).length < 6) throw new Error('Completá nombre, apellido y teléfono.');
  if (!text(email) || !/^\S+@\S+\.\S+$/.test(text(email))) throw new Error('Ingresá un correo electrónico válido.');
  const birth = new Date(`${birthDate}T12:00:00`);
  if (!birthDate || Number.isNaN(birth.getTime())) throw new Error('Ingresá una fecha de nacimiento válida.');
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) age--;
  if (age < 18) throw new Error('Para registrarte en GimAPP tenés que tener 18 años o más.');
  if (!Array.isArray(turnIds)) throw new Error('La selección de horarios no es válida. Podés enviar la solicitud sin elegir turno.');
  if (new Set(turnIds).size !== turnIds.length) throw new Error('Hay horarios repetidos en la selección.');
  if (consented !== true) throw new Error('Antes de enviar, leé y aceptá la información de privacidad');
}
function validateRegistration({ password, ...profile }) {
  validateClientProfile(profile);
  if (typeof password !== 'string' || password.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
}

export async function loadPublicCatalog(gymId = catalogGymId()) {
  if (!gymId) throw new Error('Falta identificar el gimnasio en el enlace del catálogo.');
  const { db } = await getFirebaseServices();
  const snapshot = await getDoc(doc(db, 'publicCatalog', gymId));
  if (!snapshot.exists() || snapshot.data().published !== true) throw new Error('Este catálogo no está disponible. Pedí al gimnasio su enlace actualizado');
  return { ...snapshot.data(), gymId };
}

async function saveInitialRequest({ user, gymId, catalog, firstName, lastName, phone, birthDate, turnIds, consented, removeNewUserOnFailure }) {
  try {
    validateClientProfile({ firstName, lastName, phone, birthDate, turnIds, email: user.email, consented });
    const validTurnIds = new Set(Array.isArray(catalog.turnIds) ? catalog.turnIds : (catalog.turns || []).map(turn => turn.id));
    if (turnIds.some(id => !validTurnIds.has(id))) throw new Error('Uno de los horarios seleccionados ya no pertenece al catálogo publicado. Actualizá la página y volvé a elegir.');
    const { db } = await getClientServices();
    const requestRef = doc(db, 'gyms', gymId, 'requests', user.uid);
    if (!removeNewUserOnFailure) {
      try {
        const existingRequest = await getDoc(requestRef);
        if (existingRequest.exists()) throw new Error('Esta cuenta ya tiene una solicitud en este gimnasio. Iniciá sesión para consultar su estado.');
      } catch (error) {
        if (error?.code !== 'permission-denied' && error?.code !== 'firestore/permission-denied') throw error;
      }
    }
    if (!user.emailVerified && user.email) await sendEmailVerification(user);
    await setDoc(requestRef, {
      clientUid: user.uid,
      firstName: text(firstName),
      lastName: text(lastName),
      phone: text(phone),
      email: user.email || null,
      birthDate: Timestamp.fromDate(new Date(`${birthDate}T12:00:00`)),
      requestedTurnIds: [...new Set(turnIds)],
      status: 'pending',
      privacyPolicyVersion: 'test-only-v1',
      consentGiven: true,
      consentedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { gymId, requestId: user.uid, user };
  } catch (error) {
    if (removeNewUserOnFailure) await deleteUser(user).catch(() => undefined);
    throw error;
  }
}

export async function registerClientWithPassword({ gymId = catalogGymId(), firstName, lastName, phone, birthDate, turnIds, email, password, consented }) {
  if (!gymId) throw new Error('Falta identificar el gimnasio en el enlace del catálogo.');
  const catalog = await loadPublicCatalog(gymId);
  validateRegistration({ firstName, lastName, phone, birthDate, turnIds, email, password, consented });
  const { auth } = await getClientServices();
  let user;
  let isNewUser = false;
  try {
    const credential = await createUserWithEmailAndPassword(auth, text(email), password);
    user = credential.user;
    isNewUser = true;
  } catch (error) {
    if (error?.code !== 'auth/email-already-in-use') throw error;
    const credential = await signInWithEmailAndPassword(auth, text(email), password);
    user = credential.user;
  }
  return saveInitialRequest({ user, gymId, catalog, firstName, lastName, phone, birthDate, turnIds, consented, removeNewUserOnFailure: isNewUser });
}

export async function registerClientWithGoogle({ gymId = catalogGymId(), firstName, lastName, phone, birthDate, turnIds, consented }) {
  if (!gymId) throw new Error('Falta identificar el gimnasio en el enlace del catálogo.');
  const catalog = await loadPublicCatalog(gymId);
  const { auth } = await getClientServices();
  const credential = await signInWithPopup(auth, googleProvider());
  return saveInitialRequest({ user: credential.user, gymId, catalog, firstName, lastName, phone, birthDate, turnIds, consented, removeNewUserOnFailure: getAdditionalUserInfo(credential)?.isNewUser === true });
}

export async function signInClientWithPassword({ email, password }) {
  const { auth } = await getClientServices();
  return signInWithEmailAndPassword(auth, text(email), password);
}

export async function signInClientWithGoogle() {
  const { auth } = await getClientServices();
  return signInWithPopup(auth, googleProvider());
}

export async function loadClientPortalData({ gymId = catalogGymId(), user }) {
  if (!gymId) throw new Error('Falta identificar el gimnasio en el enlace del catálogo.');
  if (!user?.uid) throw new Error('La sesión del cliente no está disponible.');
  const { db } = await getClientServices();
  const readOwnDoc = async reference => {
    try {
      const snapshot = await getDoc(reference);
      return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
    } catch (error) {
      if (error?.code === 'permission-denied' || error?.code === 'firestore/permission-denied') return null;
      throw error;
    }
  };
  const [request, client] = await Promise.all([
    readOwnDoc(doc(db, 'gyms', gymId, 'requests', user.uid)),
    readOwnDoc(doc(db, 'gyms', gymId, 'clients', user.uid)),
  ]);
  if (!request && !client) throw new Error('Esta cuenta no tiene una solicitud ni un alta vinculada a este gimnasio. Usá el enlace del catálogo donde te registraste.');
  const eligibleForPolls = request?.status === 'pending' || client?.status === 'active';
  let polls = [];
  if (eligibleForPolls) {
    try {
      const pollSnapshots = await getDocs(collection(db, 'gyms', gymId, 'schedulePolls'));
      const now = Date.now();
      polls = await Promise.all(pollSnapshots.docs.map(async pollDoc => {
        const poll = { id: pollDoc.id, ...pollDoc.data() };
        if (poll.status !== 'open' || !poll.closesAt?.toDate || poll.closesAt.toDate().getTime() <= now) return null;
        const voteSnapshot = await getDoc(doc(db, 'gyms', gymId, 'schedulePolls', poll.id, 'votes', user.uid));
        return { ...poll, vote: voteSnapshot.exists() ? voteSnapshot.data() : null };
      }));
      polls = polls.filter(Boolean).sort((a, b) => (a.closesAt?.toMillis?.() || 0) - (b.closesAt?.toMillis?.() || 0));
    } catch (error) {
      if (error?.code !== 'permission-denied' && error?.code !== 'firestore/permission-denied') throw error;
      polls = [];
    }
  }
  return { request, client, polls };
}

export async function requestClientTurns({ gymId = catalogGymId(), user, turnIds }) {
  if (!gymId || !user?.uid) throw new Error('No se pudo identificar la cuenta o el gimnasio.');
  if (!Array.isArray(turnIds) || turnIds.length === 0) throw new Error('Seleccioná al menos un horario nuevo.');
  const { db } = await getClientServices();
  const requestRef = doc(db, 'gyms', gymId, 'requests', user.uid);
  const clientRef = doc(db, 'gyms', gymId, 'clients', user.uid);
  const [requestSnapshot, catalog] = await Promise.all([
    getDoc(requestRef), loadPublicCatalog(gymId),
  ]);
  let clientSnapshot = null;
  try { clientSnapshot = await getDoc(clientRef); }
  catch (error) {
    if (error?.code !== 'permission-denied' && error?.code !== 'firestore/permission-denied') throw error;
  }
  if (!requestSnapshot.exists() || !['approved', 'rejected'].includes(requestSnapshot.data().status)) throw new Error('Tu solicitud anterior todavía está pendiente de revisión.');
  const request = requestSnapshot.data();
  const client = clientSnapshot?.exists() ? clientSnapshot.data() : null;
  const activeClient = client?.status === 'active';
  if (request.status === 'approved' && !activeClient) throw new Error('Tu inscripción no está activa en este gimnasio.');
  const validIds = new Set(Array.isArray(catalog.turnIds) ? catalog.turnIds : (catalog.turns || []).map(turn => turn.id));
  const selectedIds = [...new Set(turnIds)];
  if (selectedIds.some(id => !validIds.has(id))) throw new Error('Algún horario ya no está publicado. Actualizá la página y volvé a elegir.');
  const turnsById = new Map((catalog.turns || []).map(turn => [turn.id, turn]));
  if (selectedIds.some(id => {
    const turn = turnsById.get(id);
    return !turn || (Number(turn.capacity) <= Number(turn.enrolled) && turn.waitlist !== true);
  })) throw new Error('Algún horario ya no tiene vacantes ni lista de espera. Actualizá el catálogo.');
  const assignedIds = activeClient && Array.isArray(client.assignedTurnIds) ? client.assignedTurnIds : [];
  if (selectedIds.some(id => assignedIds.includes(id))) throw new Error('Elegí solo horarios que todavía no tenés asignados.');

  await updateDoc(requestRef, {
    requestedTurnIds: selectedIds,
    status: 'pending',
    rejectionMessage: null,
    updatedAt: serverTimestamp(),
  });
  return { requestId: user.uid };
}

export async function signOutClient() {
  const { auth } = await getClientServices();
  await signOut(auth);
}

export async function getCurrentClientUser() {
  const { auth } = await getClientServices();
  return new Promise(resolve => {
    const unsubscribe = onAuthStateChanged(auth, user => {
      unsubscribe();
      resolve(user);
    }, () => resolve(null));
  });
}

export async function submitSchedulePollVote({ gymId = catalogGymId(), user, pollId, optionIds, consented }) {
  if (!gymId || !user?.uid || !pollId) throw new Error('No se pudo identificar la cuenta, el gimnasio o la encuesta.');
  if (!Array.isArray(optionIds) || optionIds.length < 1 || new Set(optionIds).size !== optionIds.length) throw new Error('Seleccioná al menos una opción, sin repetir.');
  if (consented !== true) throw new Error('Aceptá el uso de tu elección antes de votar.');
  const { db } = await getClientServices();
  const pollRef = doc(db, 'gyms', gymId, 'schedulePolls', pollId);
  const pollSnapshot = await getDoc(pollRef);
  if (!pollSnapshot.exists()) throw new Error('La encuesta ya no está disponible.');
  const poll = pollSnapshot.data();
  if (poll.status !== 'open' || !poll.closesAt?.toDate || poll.closesAt.toDate().getTime() <= Date.now()) throw new Error('El plazo de esta encuesta terminó.');
  const options = Array.isArray(poll.options) ? poll.options : [];
  if (optionIds.some(id => !options.includes(id))) throw new Error('Una opción ya no pertenece a esta encuesta. Actualizá la página.');
  if (poll.allowMultiple !== true && optionIds.length !== 1) throw new Error('Esta encuesta permite elegir una sola opción.');
  const voteRef = doc(db, 'gyms', gymId, 'schedulePolls', pollId, 'votes', user.uid);
  const existing = await getDoc(voteRef);
  await setDoc(voteRef, {
    uid: user.uid,
    optionIds: [...optionIds],
    createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
    consentGiven: true,
    consentedAt: serverTimestamp(),
  });
  return { pollId };
}
