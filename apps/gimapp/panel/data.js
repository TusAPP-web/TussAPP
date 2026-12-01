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
  runTransaction,
  serverTimestamp,
  Timestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { getFirebaseServices } from '../firebase.js';

function cleanText(value) { return String(value || '').trim().replace(/\s+/g, ' '); }
function gymDoc(db, gymId) { return doc(db, 'gyms', gymId); }

export async function getPlanChangeRequest(gymId, ownerUid) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDoc(doc(db, 'gyms', gymId, 'planChangeRequests', ownerUid));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

export async function createPlanChangeRequest({ gymId, ownerUid, requestedPlan }) {
  const { db } = await getFirebaseServices();
  const plan = String(requestedPlan || '').trim().toLowerCase();
  if (!['pro', 'gold'].includes(plan)) throw new Error('Solo se puede solicitar PRO o GOLD.');

  const gymSnapshot = await getDoc(gymDoc(db, gymId));
  if (!gymSnapshot.exists()) throw new Error('No se encontró el gimnasio de esta cuenta.');
  const gym = gymSnapshot.data();
  if (gym.ownerUid !== ownerUid) throw new Error('Solo el propietario puede solicitar un cambio de plan.');

  const currentPlan = String(gym.plan || 'free').trim().toLowerCase();
  const rank = { free: 0, pro: 1, gold: 2 };
  if (!(rank[plan] > rank[currentPlan])) throw new Error('Solo podés solicitar una mejora respecto de tu plan actual.');

  const requestRef = doc(db, 'gyms', gymId, 'planChangeRequests', ownerUid);
  const previousRequest = await getDoc(requestRef);
  if (previousRequest.exists() && ['pending', 'reviewing'].includes(previousRequest.data().status)) {
    throw new Error('Ya tenés una solicitud pendiente de revisión.');
  }

  const requestData = {
    requestedBy: ownerUid,
    currentPlan,
    requestedPlan: plan,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (previousRequest.exists()) requestData.rejectionReason = null;
  await setDoc(requestRef, requestData, { merge: true });
  return { requestId: ownerUid };
}

export async function getGymProfile(gymId) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDoc(gymDoc(db, gymId));
  if (!snapshot.exists()) throw new Error('No se encontró el gimnasio de esta cuenta.');
  return { id: snapshot.id, ...snapshot.data() };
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

export async function getClients(gymId) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDocs(query(collection(db, 'gyms', gymId, 'clients'), orderBy('lastName', 'asc'), limit(500)));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function getClientAttendance({ gymId, clientUid }) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDocs(query(
    collection(db, 'gyms', gymId, 'attendance'),
    where('clientUid', '==', clientUid),
    limit(500),
  ));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

export async function getCashEntries(gymId) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDocs(query(collection(db, 'gyms', gymId, 'cash'), orderBy('date', 'desc'), limit(1000)));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function getCatalogConfiguration(gymId) {
  const { db } = await getFirebaseServices();
  const [gymSnapshot, catalogSnapshot] = await Promise.all([
    getDoc(gymDoc(db, gymId)),
    getDoc(doc(db, 'publicCatalog', gymId)),
  ]);
  const catalog = catalogSnapshot.exists() ? catalogSnapshot.data() : { gymName: '', turns: [], published: false };
  const gym = gymSnapshot.exists() ? gymSnapshot.data() : {};
  return {
    ...catalog,
    turns: Array.isArray(gym.scheduleTurns) ? gym.scheduleTurns : (Array.isArray(catalog.turns) ? catalog.turns : []),
    allowScheduleOverlaps: gym.allowScheduleOverlaps === true,
  };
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
    turnIds: scheduleTurns.map(turn => turn.id),
    published: Boolean(published),
    clientRegistrationEnabled: true,
    clientRegistrationMode: 'test',
    privacyPolicyVersion: 'test-only-v1',
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function updateGymProfile(gymId, values) {
  const { db } = await getFirebaseServices();
  await updateDoc(gymDoc(db, gymId), { ...values, updatedAt: serverTimestamp() });
}

async function syncPublicCatalogEnrollment(gymId) {
  const { db } = await getFirebaseServices();
  const publicRef = doc(db, 'publicCatalog', gymId);
  const [publicSnapshot, clientsSnapshot] = await Promise.all([
    getDoc(publicRef),
    getDocs(collection(db, 'gyms', gymId, 'clients')),
  ]);
  if (!publicSnapshot.exists()) return;
  const catalog = publicSnapshot.data();
  const activeClients = clientsSnapshot.docs.map(item => item.data()).filter(client => client.status === 'active');
  const turns = (Array.isArray(catalog.turns) ? catalog.turns : []).map(turn => ({
    ...turn,
    enrolled: activeClients.filter(client => Array.isArray(client.assignedTurnIds) && client.assignedTurnIds.includes(turn.id)).length,
  }));
  await setDoc(publicRef, { turns, turnIds: turns.map(turn => turn.id), updatedAt: serverTimestamp() }, { merge: true });
}

export async function approveRequest({ gymId, requestId, actorUid, assignedTurnIds = [] }) {
  const { db } = await getFirebaseServices();
  const requestRef = doc(db, 'gyms', gymId, 'requests', requestId);
  const requestSnapshot = await getDoc(requestRef);
  if (!requestSnapshot.exists()) throw new Error('La solicitud ya no existe.');
  const request = requestSnapshot.data();
  if (request.status !== 'pending') throw new Error('La solicitud ya fue atendida.');

  const publicSnapshot = await getDoc(doc(db, 'publicCatalog', gymId));
  if (!publicSnapshot.exists() || publicSnapshot.data().published !== true) throw new Error('El catálogo de este gimnasio no está publicado.');
  const catalog = publicSnapshot.data();
  const clientRef = doc(db, 'gyms', gymId, 'clients', request.clientUid);
  const [existingClientSnapshot, clientsSnapshot] = await Promise.all([
    getDoc(clientRef),
    getDocs(collection(db, 'gyms', gymId, 'clients')),
  ]);
  const existingClient = existingClientSnapshot.exists() ? existingClientSnapshot.data() : null;
  const existingAssignedTurnIds = Array.isArray(existingClient?.assignedTurnIds) ? existingClient.assignedTurnIds : [];
  const requestedTurnIds = Array.isArray(request.requestedTurnIds) ? [...new Set(request.requestedTurnIds)] : [];
  // Una solicitud sin turno también puede aprobarse como alta; el cliente podrá pedir horarios después.
  const finalAssignedTurnIds = [...new Set([
    ...existingAssignedTurnIds,
    ...requestedTurnIds,
    ...(Array.isArray(assignedTurnIds) ? assignedTurnIds : []),
  ])];
  const activeClients = clientsSnapshot.docs.map(item => item.data()).filter(client => client.status === 'active');
  const publishedTurnIds = new Set(Array.isArray(catalog.turnIds) ? catalog.turnIds : []);
  const publicTurns = Array.isArray(catalog.turns) ? catalog.turns : [];
  for (const turnId of requestedTurnIds) {
    if (existingAssignedTurnIds.includes(turnId)) continue;
    const turn = publicTurns.find(item => item.id === turnId);
    if (!publishedTurnIds.has(turnId) || !turn) throw new Error('Uno de los horarios solicitados ya no está publicado. Actualizá el catálogo antes de aprobar.');
    const enrolled = activeClients.filter(client => Array.isArray(client.assignedTurnIds) && client.assignedTurnIds.includes(turnId)).length;
    if (enrolled >= Number(turn.capacity)) throw new Error(`El horario ${turn.day} ${turn.start}–${turn.end} ya completó su cupo. No se aprobó la solicitud.`);
  }

  const displayId = existingClient?.displayId || `CL-${request.clientUid.slice(0, 8).toUpperCase()}`;
  const batch = writeBatch(db);
  batch.set(clientRef, {
    clientUid: request.clientUid,
    displayId,
    firstName: request.firstName,
    lastName: request.lastName,
    phone: request.phone,
    birthDate: request.birthDate || existingClient?.birthDate || null,
    email: request.email || null,
    assignedTurnIds: finalAssignedTurnIds,
    status: 'active',
    joinedAt: existingClient?.joinedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  }, { merge: true });
  batch.update(requestRef, { status: 'approved', clientId: displayId, reviewedBy: actorUid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, 'gyms', gymId, 'audit', `request-approved-${requestId}-${Date.now()}`), { type: 'request-approved', requestId, clientUid: request.clientUid, actorUid, createdAt: serverTimestamp() });
  await batch.commit();
  await syncPublicCatalogEnrollment(gymId);
  return { clientId: displayId };
}

export async function rejectRequest({ gymId, requestId, actorUid, message = '' }) {
  const { db } = await getFirebaseServices();
  const requestRef = doc(db, 'gyms', gymId, 'requests', requestId);
  const snapshot = await getDoc(requestRef);
  if (!snapshot.exists() || snapshot.data().status !== 'pending') throw new Error('La solicitud ya fue atendida o no existe.');
  await updateDoc(requestRef, { status: 'rejected', rejectionMessage: cleanText(message) || null, reviewedBy: actorUid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await setDoc(doc(db, 'gyms', gymId, 'audit', `request-rejected-${requestId}-${Date.now()}`), { type: 'request-rejected', requestId, actorUid, createdAt: serverTimestamp() });
}

export async function saveAttendance({ gymId, trainerUid, clientUid, turnId, date, status }) {
  if (!['present', 'absent'].includes(status)) throw new Error('El estado de asistencia no es válido.');
  const { db } = await getFirebaseServices();
  const attendanceRef = doc(db, 'gyms', gymId, 'attendance', date + '_' + turnId + '_' + clientUid);
  const historyRef = doc(collection(db, 'gyms', gymId, 'clientAssignmentHistory'));
  await runTransaction(db, async transaction => {
    transaction.set(attendanceRef, { clientUid, trainerUid, turnId, date, status, updatedAt: serverTimestamp() }, { merge: true });
    transaction.set(historyRef, { clientUid, actorUid: trainerUid, action: 'attendance', turnId, date, status, createdAt: serverTimestamp() });
  });
}

export async function getClientAssignmentHistory({ gymId, clientUid }) {
  const { db } = await getFirebaseServices();
  const snapshot = await getDocs(query(collection(db, 'gyms', gymId, 'clientAssignmentHistory'), where('clientUid', '==', clientUid), limit(300)));
  return snapshot.docs.map(item => ({ id: item.id, ...item.data() })).sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

async function mutateClientTurn({ gymId, clientUid, actorUid, turnId, fromTurnId = null, action }) {
  const { db } = await getFirebaseServices();
  const clientRef = doc(db, 'gyms', gymId, 'clients', clientUid);
  const gymRef = gymDoc(db, gymId);
  const catalogRef = doc(db, 'publicCatalog', gymId);
  const historyRef = doc(collection(db, 'gyms', gymId, 'clientAssignmentHistory'));
  const targetCounterRef = doc(db, 'gyms', gymId, 'turnEnrollment', turnId);
  const sourceCounterRef = fromTurnId ? doc(db, 'gyms', gymId, 'turnEnrollment', fromTurnId) : null;
  // Firestore Web transactions cannot read queries. Count only clients assigned
  // to the affected turns; the per-turn counters serialize concurrent changes.
  const [targetClientsSnapshot, sourceClientsSnapshot] = await Promise.all([
    getDocs(query(collection(db, 'gyms', gymId, 'clients'), where('assignedTurnIds', 'array-contains', turnId))),
    fromTurnId
      ? getDocs(query(collection(db, 'gyms', gymId, 'clients'), where('assignedTurnIds', 'array-contains', fromTurnId)))
      : Promise.resolve(null),
  ]);
  const targetBaseline = targetClientsSnapshot.docs.filter(item => item.data().status === 'active').length;
  const sourceBaseline = sourceClientsSnapshot
    ? sourceClientsSnapshot.docs.filter(item => item.data().status === 'active').length
    : 0;
  await runTransaction(db, async transaction => {
    const [clientSnapshot, gymSnapshot, catalogSnapshot, targetCounterSnapshot, sourceCounterSnapshot] = await Promise.all([
      transaction.get(clientRef), transaction.get(gymRef), transaction.get(catalogRef),
      transaction.get(targetCounterRef), sourceCounterRef ? transaction.get(sourceCounterRef) : Promise.resolve(null),
    ]);
    if (!clientSnapshot.exists() || clientSnapshot.data().status !== 'active') throw new Error('El cliente no está activo o no existe.');
    if (!gymSnapshot.exists()) throw new Error('No se encontró el gimnasio.');
    const client = clientSnapshot.data();
    const assigned = Array.isArray(client.assignedTurnIds) ? [...client.assignedTurnIds] : [];
    const gymData = gymSnapshot.data();
    const catalogData = catalogSnapshot.exists() ? catalogSnapshot.data() : {};
    const turns = Array.isArray(gymData.scheduleTurns) ? gymData.scheduleTurns : (Array.isArray(catalogData.turns) ? catalogData.turns : []);
    const configuredTurnIds = Array.isArray(catalogData.turnIds) ? catalogData.turnIds : turns.map(item => item.id);
    const target = turns.find(item => item.id === turnId);
    if (action !== 'remove' && (!target || !configuredTurnIds.includes(turnId))) throw new Error('El horario elegido ya no está configurado.');
    const targetCount = Math.max(targetBaseline, targetCounterSnapshot && targetCounterSnapshot.exists() ? Number(targetCounterSnapshot.data().enrolled || 0) : 0);
    const source = fromTurnId ? turns.find(item => item.id === fromTurnId) || null : null;
    const sourceCount = fromTurnId ? Math.max(sourceBaseline, sourceCounterSnapshot && sourceCounterSnapshot.exists() ? Number(sourceCounterSnapshot.data().enrolled || 0) : 0) : null;
    if (action === 'remove') {
      if (!assigned.includes(turnId)) throw new Error('El cliente ya no está asignado a ese turno.');
      transaction.update(clientRef, { assignedTurnIds: assigned.filter(id => id !== turnId), updatedAt: serverTimestamp() });
      transaction.set(targetCounterRef, { enrolled: Math.max(0, targetCount - 1), updatedAt: serverTimestamp() }, { merge: true });
      transaction.set(historyRef, { clientUid, actorUid, action: 'removed', turnId, turnLabel: target ? target.day + ' ' + target.start + '–' + target.end + ' · ' + target.discipline : 'Turno anterior (' + turnId + ')', createdAt: serverTimestamp() });
      return;
    }
    if (assigned.includes(turnId)) throw new Error('El cliente ya está asignado a este turno.');
    if (fromTurnId && !assigned.includes(fromTurnId)) throw new Error('El cliente ya no está asignado al turno de origen. Actualizá la pantalla.');
    const targetCapacity = Number(target.capacity);
    if (!Number.isFinite(targetCapacity) || targetCapacity < 1) throw new Error('El turno no tiene una capacidad válida. No se modificó la asignación.');
    if (targetCount >= targetCapacity) throw new Error('Este turno está completo. No se modificó la asignación.');
    const next = assigned.filter(id => !fromTurnId || id !== fromTurnId);
    next.push(turnId);
    transaction.update(clientRef, { assignedTurnIds: [...new Set(next)], updatedAt: serverTimestamp() });
    transaction.set(targetCounterRef, { enrolled: targetCount + 1, updatedAt: serverTimestamp() }, { merge: true });
    if (fromTurnId) transaction.set(sourceCounterRef, { enrolled: Math.max(0, sourceCount - 1), updatedAt: serverTimestamp() }, { merge: true });
    transaction.set(historyRef, { clientUid, actorUid, action: fromTurnId ? 'changed' : 'assigned', fromTurnId: fromTurnId || null, fromTurnLabel: source ? source.day + ' ' + source.start + '–' + source.end + ' · ' + source.discipline : null, turnId, turnLabel: target.day + ' ' + target.start + '–' + target.end + ' · ' + target.discipline, createdAt: serverTimestamp() });
  });
  // La asignación ya quedó confirmada. La sincronización del catálogo público
  // es secundaria y no debe mostrar un error de operación fallida después del commit.
  let catalogSynced = true;
  try {
    const actorTeamSnapshot = await getDoc(doc(db, 'gyms', gymId, 'team', actorUid));
    const canSyncCatalog = actorTeamSnapshot.exists() && ['owner', 'complete'].includes(actorTeamSnapshot.data().role);
    const publicCatalogSnapshot = await getDoc(catalogRef);
    // Si está publicado, solo el rol autorizado puede completar la sincronización.
    if (publicCatalogSnapshot.exists() && publicCatalogSnapshot.data().published === true) {
      catalogSynced = false;
      if (canSyncCatalog) {
        await syncPublicCatalogEnrollment(gymId);
        catalogSynced = true;
      }
    }
  } catch (syncError) {
    catalogSynced = false;
    console.warn('La asignación se guardó, pero no se pudo sincronizar el catálogo público.', syncError);
  }
  return { catalogSynced };
}
export async function assignClientToTurn(args) { return mutateClientTurn({ ...args, action: 'assign' }); }
export async function changeClientTurn(args) { return mutateClientTurn({ ...args, action: 'change' }); }
export async function removeClientFromTurn(args) { return mutateClientTurn({ ...args, action: 'remove' }); }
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
    discipline: cleanText(turn.discipline), instructor: cleanText(turn.instructor) || '', capacity: Number(turn.capacity) || 0, enrolled: Number(turn.enrolled) || 0,
    waitlist: Boolean(turn.waitlist),
  }));
  await setDoc(doc(db, 'publicCatalog', gymId), { gymName: cleanText(gymName), turns: publicTurns, turnIds: publicTurns.map(turn => turn.id), published: Boolean(published), updatedAt: serverTimestamp() }, { merge: true });
}

export async function createSchedulePoll({ gymId, actorUid, title, options, closesAt, allowMultiple }) {
  const cleanTitle = cleanText(title);
  const cleanOptions = (Array.isArray(options) ? options : []).map(cleanText).filter(Boolean);
  if (cleanTitle.length < 4 || cleanTitle.length > 120) throw new Error('El título debe tener entre 4 y 120 caracteres.');
  if (cleanOptions.length < 2 || cleanOptions.length > 8) throw new Error('Ingresá entre 2 y 8 opciones de horario.');
  if (new Set(cleanOptions.map(value => value.toLocaleLowerCase('es-AR'))).size !== cleanOptions.length) throw new Error('No repitas opciones en la encuesta.');
  const closeDate = new Date(closesAt);
  if (!closesAt || Number.isNaN(closeDate.getTime()) || closeDate.getTime() <= Date.now()) throw new Error('Elegí una fecha y hora de cierre futura.');
  const { db } = await getFirebaseServices();
  const ref = await addDoc(collection(db, 'gyms', gymId, 'schedulePolls'), {
    title: cleanTitle,
    options: cleanOptions,
    allowMultiple: allowMultiple === true,
    closesAt: Timestamp.fromDate(closeDate),
    status: 'open',
    createdBy: actorUid,
    createdAt: serverTimestamp(),
  });
  return { id: ref.id };
}

export async function getSchedulePollsWithResults(gymId) {
  const { db } = await getFirebaseServices();
  const pollsSnapshot = await getDocs(collection(db, 'gyms', gymId, 'schedulePolls'));
  const polls = await Promise.all(pollsSnapshot.docs.map(async item => {
    const poll = { id: item.id, ...item.data() };
    const votesSnapshot = await getDocs(collection(db, 'gyms', gymId, 'schedulePolls', item.id, 'votes'));
    const counts = Object.fromEntries((Array.isArray(poll.options) ? poll.options : []).map(option => [option, 0]));
    votesSnapshot.docs.forEach(voteDoc => (voteDoc.data().optionIds || []).forEach(option => {
      if (Object.prototype.hasOwnProperty.call(counts, option)) counts[option]++;
    }));
    return { ...poll, voteCount: votesSnapshot.size, counts };
  }));
  return polls.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

export async function closeSchedulePoll({ gymId, pollId }) {
  const { db } = await getFirebaseServices();
  await updateDoc(doc(db, 'gyms', gymId, 'schedulePolls', pollId), {
    status: 'closed',
    closedAt: serverTimestamp(),
  });
}
