// GimAPP · versión 0.1 · 3 de noviembre de 2026.
// Operaciones del panel que persisten datos del gimnasio autenticado.
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { getFirebaseServices } from '../firebase.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-functions.js';

function cleanText(value) { return String(value || '').trim().replace(/\s+/g, ' '); }
function gymDoc(db, gymId) { return doc(db, 'gyms', gymId); }

export async function getGymProfile(gymId) {
  return (await getGymWorkspace(gymId)).gym;
}

export async function getPendingRequests(gymId) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDocs(query(
    collection(db, 'gyms', gymId, 'requests'),
    where('status', '==', 'pending'),
    limit(100),
  ));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
    .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
}

export async function getClients(gymId, assignedTurnIds = null) {
  const { db } = await getFirebaseServices();
  const clientsRef = collection(db, 'gyms', gymId, 'clients');
  if (!Array.isArray(assignedTurnIds)) {
    const snapshot = await getDocs(query(clientsRef, orderBy('lastName', 'asc'), limit(500)));
    return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  }
  const ids = [...new Set(assignedTurnIds.filter(id => typeof id === 'string' && id))];
  if (!ids.length) return [];
  const chunks = [];
  for (let index = 0; index < ids.length; index += 30) chunks.push(ids.slice(index, index + 30));
  const snapshots = await Promise.all(chunks.map(group =>
    getDocs(query(clientsRef, where('assignedTurnIds', 'array-contains-any', group), limit(500)))
  ));
  const unique = new Map();
  snapshots.forEach(snapshot => snapshot.docs.forEach(item => unique.set(item.id, { id: item.id, ...item.data() })));
  return [...unique.values()].sort((a, b) => String(a.lastName || '').localeCompare(String(b.lastName || ''), 'es'));
}

export async function getCashEntries(gymId) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDocs(query(collection(db, 'gyms', gymId, 'cash'), orderBy('date', 'desc'), limit(1000)));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function getCatalogConfiguration(gymId) {
  return (await getGymWorkspace(gymId)).catalog;
}

export async function saveGymSchedule({ gymId, turns, allowScheduleOverlaps, gymName, published }) {
  const { db } = await getFirebaseServices();
  const scheduleTurns = (Array.isArray(turns) ? turns : []).map(turn => ({
    id: cleanText(turn.id),
    day: cleanText(turn.day),
    start: cleanText(turn.start),
    end: cleanText(turn.end),
    discipline: cleanText(turn.discipline),
    instructor: cleanText(turn.instructor) || '',
    capacity: Math.max(1, Number(turn.capacity) || 10),
    enrolled: Number(turn.enrolled) || 0,
    waitlist: turn.waitlist !== false,
  }));
  await updateDoc(gymDoc(db, gymId), {
    scheduleTurns,
    allowScheduleOverlaps: Boolean(allowScheduleOverlaps),
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'publicCatalog', gymId), {
    gymName: cleanText(gymName),
    turns: scheduleTurns,
    published: Boolean(published),
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function updateGymProfile(gymId, values) {
  const { db } = await getFirebaseServices();
  await updateDoc(gymDoc(db, gymId), { ...values, updatedAt: serverTimestamp() });
}

export async function approveRequest({ gymId, requestId, assignedTurnIds = [] }) {
  const { app } = await getFirebaseServices();
  const approve = httpsCallable(getFunctions(app, 'southamerica-east1'), 'approveClientRequest');
  const result = await approve({ gymId, requestId, assignedTurnIds });
  return result.data;
}

export async function rejectRequest({ gymId, requestId, actorUid, message = '' }) {
  const { db } = await getFirebaseServices();
  const requestRef = doc(db, 'gyms', gymId, 'requests', requestId);
  await updateDoc(requestRef, { status: 'rejected', rejectionMessage: cleanText(message) || null, reviewedBy: actorUid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await setDoc(doc(db, 'gyms', gymId, 'audit', `request-rejected-${requestId}`), { type: 'request-rejected', requestId, actorUid, createdAt: serverTimestamp() });
}

export async function saveAttendance({ gymId, trainerUid, clientUid, turnId, date, status }) {
  if (!['present', 'absent'].includes(status)) throw new Error('El estado de asistencia no es válido.');
  const { db } = await getFirebaseServices();
  const id = `${date}_${turnId}_${clientUid}`;
  await setDoc(doc(db, 'gyms', gymId, 'attendance', id), { clientUid, trainerUid, turnId, date, status, updatedAt: serverTimestamp() }, { merge: true });
}

export async function addCashEntry({ gymId, type, amount, category, note, date, actorUid }) {
  if (!['income', 'expense'].includes(type)) throw new Error('El tipo de movimiento no es válido.');
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) throw new Error('Ingresá un importe mayor que cero.');
  const { db } = await getFirebaseServices();
  return addDoc(collection(db, 'gyms', gymId, 'cash'), { type, amount: numericAmount, category: cleanText(category), note: cleanText(note) || null, date, actorUid, createdAt: serverTimestamp() });
}

export async function savePublicCatalog({ gymId, gymName, turns, published }) {
  const { db } = await getFirebaseServices();
  const publicTurns = (Array.isArray(turns) ? turns : []).map(turn => ({
    id: cleanText(turn.id), day: cleanText(turn.day), start: cleanText(turn.start), end: cleanText(turn.end),
    discipline: cleanText(turn.discipline), capacity: Number(turn.capacity) || 0, enrolled: Number(turn.enrolled) || 0,
    waitlist: Boolean(turn.waitlist),
  }));
  await setDoc(doc(db, 'publicCatalog', gymId), { gymName: cleanText(gymName), turns: publicTurns, published: Boolean(published), updatedAt: serverTimestamp() }, { merge: true });
}


export async function getPlanRequests(gymId) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDocs(query(
    collection(db, 'gyms', gymId, 'planRequests'),
    orderBy('createdAt', 'desc'),
    limit(10),
  ));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function requestPlanChange({ gymId, requestedPlan }) {
  if (!['pro', 'gold'].includes(requestedPlan)) {
    throw new Error('Seleccioná un plan válido.');
  }
  const { app } = await getFirebaseServices();
  const submit = httpsCallable(getFunctions(app, 'southamerica-east1'), 'requestPlanChange');
  const result = await submit({ gymId, requestedPlan });
  return result.data;
}


async function callTeamFunction(name, data) {
  const { app } = await getFirebaseServices();
  const callable = httpsCallable(getFunctions(app, 'southamerica-east1'), name);
  const result = await callable(data);
  return result.data;
}

export async function listTeam(gymId) {
  return callTeamFunction('listTeam', { gymId });
}
export async function createTeamInvitation(values) {
  return callTeamFunction('createTeamInvitation', values);
}
export async function updateTeamMember(values) {
  return callTeamFunction('updateTeamMember', values);
}
export async function revokeTeamInvitation(values) {
  return callTeamFunction('revokeTeamInvitation', values);
}
export async function deactivateTeamMember(values) {
  return callTeamFunction('deactivateTeamMember', values);
}

export async function assignClientToTurn({ gymId, clientUid, turnId }) {
  return callTeamFunction('assignClientToTurn', { gymId, clientUid, turnId });
}

export async function getGymWorkspace(gymId) {
  return callTeamFunction('getGymWorkspace', { gymId });
}

export async function getClientProfile({ gymId, clientUid }) {
  return callTeamFunction('getClientProfile', { gymId, clientUid });
}
