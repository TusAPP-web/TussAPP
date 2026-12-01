const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');

setGlobalOptions({ region: 'us-central1', maxInstances: 3 });

// TusAPP Admin runs in Punto Electro. GimAPP remains in its own Firebase project.
// The deployed function service account must be granted Firestore access in GimAPP.
const adminApp = initializeApp();
const adminDb = getFirestore(adminApp);

const GIMAPP_PROJECT_ID = 'gimapp-67719';
const gimappApp = initializeApp({
  credential: applicationDefault(),
  projectId: GIMAPP_PROJECT_ID,
}, 'gimapp-plan-target');
const gimappDb = getFirestore(gimappApp);

const VALID_PLANS = new Set(['free', 'pro', 'gold']);
const CALLABLE_OPTIONS = { cors: ['https://tusapp-web.github.io'] };

function requireString(value, field, maxLength = 128) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength || value.includes('/')) {
    throw new HttpsError('invalid-argument', `El campo ${field} no es válido.`);
  }
  return value.trim();
}

async function requirePlatformAdmin(uid) {
  const snapshot = await adminDb.collection('platformAdmins').doc(uid).get();
  if (!snapshot.exists || snapshot.data().enabled !== true) {
    throw new HttpsError('permission-denied', 'La cuenta no está autorizada para administrar TusAPP.');
  }
}

exports.listGimappGyms = onCall(CALLABLE_OPTIONS, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Iniciá sesión para continuar.');
  }
  await requirePlatformAdmin(request.auth.uid);

  const snapshot = await gimappDb.collection('gyms').limit(200).get();
  const gyms = snapshot.docs.map((document) => {
    const data = document.data();
    return {
      gymId: document.id,
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Gimnasio sin nombre',
      plan: String(data.plan || 'free').toLowerCase(),
    };
  });
  gyms.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { gyms, limit: 200 };
});

async function syncGymPlan({ gymId, plan, adminUid, grantType = 'manual_admin', requestId = null, expectedCurrentPlan = null }) {
  const gymRef = gimappDb.collection('gyms').doc(gymId);
  const gymSnapshot = await gymRef.get();
  if (!gymSnapshot.exists) {
    throw new HttpsError('not-found', 'No se encontró ese gimnasio en GimAPP.');
  }

  const localPlan = String(gymSnapshot.data().plan || 'free').toLowerCase();
  if (expectedCurrentPlan && localPlan !== expectedCurrentPlan) {
    throw new HttpsError('failed-precondition', 'El plan cambió durante la revisión. Actualizá la lista antes de aprobar.');
  }
  const subscriptionRef = adminDb.collection('platformSubscriptions').doc(`gimapp__${gymId}`);
  const subscriptionSnapshot = await subscriptionRef.get();
  const previousPlan = subscriptionSnapshot.exists
    ? String(subscriptionSnapshot.data().plan || localPlan).toLowerCase()
    : localPlan;
  const auditRef = adminDb.collection('platformPlanAudit').doc();

  await auditRef.set({
    appId: 'gimapp',
    gymId,
    subscriptionId: subscriptionRef.id,
    adminUid,
    grantType,
    requestId,
    previousPlan,
    requestedPlan: plan,
    status: 'started',
    createdAt: FieldValue.serverTimestamp(),
  });

  try {
    await subscriptionRef.set({
      appId: 'gimapp',
      businessId: gymId,
      plan,
      accessStatus: 'active',
      grantType,
      syncStatus: 'pending',
      updatedBy: adminUid,
      updatedAt: FieldValue.serverTimestamp(),
      ...(requestId ? { sourceRequestId: requestId } : {}),
      ...(subscriptionSnapshot.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    }, { merge: true });

    await gimappDb.runTransaction(async (transaction) => {
      const latest = await transaction.get(gymRef);
      if (!latest.exists) {
        throw new HttpsError('not-found', 'El gimnasio ya no existe.');
      }
      const actualPlan = String(latest.data().plan || 'free').toLowerCase();
      if (expectedCurrentPlan && actualPlan !== expectedCurrentPlan) {
        throw new HttpsError('failed-precondition', 'El plan cambió durante la revisión. Actualizá la lista antes de aprobar.');
      }
      transaction.update(gymRef, {
        plan,
        planUpdatedAt: FieldValue.serverTimestamp(),
      });
    });

    await subscriptionRef.update({
      syncStatus: 'synced',
      lastSyncedAt: FieldValue.serverTimestamp(),
    });

    await auditRef.update({
      status: 'completed',
      completedAt: FieldValue.serverTimestamp(),
    }).catch((auditError) => {
      console.error('Plan changed but audit finalization failed', { gymId, code: auditError.code || 'unknown' });
    });

    return { success: true, gymId, previousPlan, plan, auditId: auditRef.id };
  } catch (error) {
    await subscriptionRef.update({
      syncStatus: 'failed',
      lastSyncErrorCode: error.code || 'unknown',
    }).catch(() => undefined);
    await auditRef.update({
      status: 'failed',
      failureCode: error.code || 'unknown',
      completedAt: FieldValue.serverTimestamp(),
    }).catch(() => undefined);

    if (error instanceof HttpsError) throw error;
    console.error('syncGymPlan failed', { gymId, code: error.code || 'unknown' });
    throw new HttpsError('internal', 'No se pudo completar la sincronización del plan. Revisá la auditoría antes de reintentar.');
  }
}

exports.setGymPlan = onCall(CALLABLE_OPTIONS, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Iniciá sesión para continuar.');
  }
  await requirePlatformAdmin(request.auth.uid);

  const gymId = requireString(request.data?.gymId, 'gymId');
  const plan = requireString(request.data?.plan, 'plan', 16).toLowerCase();
  if (!VALID_PLANS.has(plan)) {
    throw new HttpsError('invalid-argument', 'El plan debe ser free, pro o gold.');
  }

  return syncGymPlan({ gymId, plan, adminUid: request.auth.uid });
});

exports.listPlanRequests = onCall(CALLABLE_OPTIONS, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Iniciá sesión para continuar.');
  }
  await requirePlatformAdmin(request.auth.uid);

  const snapshot = await gimappDb.collectionGroup('planChangeRequests')
    .where('status', 'in', ['pending', 'reviewing'])
    .limit(100)
    .get();

  const requests = await Promise.all(snapshot.docs.map(async (requestDocument) => {
    const gymDocument = requestDocument.ref.parent.parent;
    if (!gymDocument) return null;
    const gymSnapshot = await gimappDb.collection('gyms').doc(gymDocument.id).get();
    const data = requestDocument.data();
    return {
      requestId: requestDocument.id,
      gymId: gymDocument.id,
      gymName: typeof gymSnapshot.data()?.name === 'string' ? gymSnapshot.data().name : 'Gimnasio',
      requestedBy: data.requestedBy || '',
      requestedPlan: data.requestedPlan || '',
      currentPlan: data.currentPlan || '',
      status: data.status || 'pending',
      createdAt: data.createdAt?.toDate?.().toISOString() || null,
      reviewStartedAt: data.reviewStartedAt?.toDate?.().toISOString() || null,
    };
  }));

  return { requests: requests.filter(Boolean).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')) };
});

exports.reviewPlanRequest = onCall(CALLABLE_OPTIONS, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Iniciá sesión para continuar.');
  }
  await requirePlatformAdmin(request.auth.uid);

  const gymId = requireString(request.data?.gymId, 'gymId');
  const requestId = requireString(request.data?.requestId, 'requestId');
  const decision = requireString(request.data?.decision, 'decision', 16);
  const rejectionReason = typeof request.data?.rejectionReason === 'string'
    ? request.data.rejectionReason.trim().slice(0, 500)
    : '';
  if (!['approved', 'rejected'].includes(decision)) {
    throw new HttpsError('invalid-argument', 'La decisión debe ser approved o rejected.');
  }

  const requestRef = gimappDb.collection('gyms').doc(gymId).collection('planChangeRequests').doc(requestId);
  const gymRef = gimappDb.collection('gyms').doc(gymId);
  const [requestSnapshot, gymSnapshot] = await Promise.all([requestRef.get(), gymRef.get()]);
  if (!requestSnapshot.exists || !gymSnapshot.exists) {
    throw new HttpsError('not-found', 'No se encontró la solicitud o el gimnasio.');
  }
  const initialData = requestSnapshot.data();
  if (initialData.requestedBy !== gymSnapshot.data().ownerUid) {
    throw new HttpsError('permission-denied', 'La solicitud no pertenece al propietario registrado del gimnasio.');
  }

  let requestData;
  await gimappDb.runTransaction(async (transaction) => {
    const latest = await transaction.get(requestRef);
    if (!latest.exists) throw new HttpsError('not-found', 'La solicitud ya no existe.');
    const data = latest.data();
    const staleReview = data.status === 'reviewing'
      && Date.now() - (data.reviewStartedAt?.toMillis?.() || 0) > 5 * 60 * 1000;
    if (data.status !== 'pending' && !staleReview) {
      throw new HttpsError('failed-precondition', 'La solicitud ya fue revisada o está siendo procesada.');
    }
    requestData = data;
    if (decision === 'rejected') {
      transaction.update(requestRef, {
        status: 'rejected',
        rejectionReason: rejectionReason || null,
        reviewedBy: request.auth.uid,
        reviewedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      transaction.update(requestRef, {
        status: 'reviewing',
        reviewedBy: request.auth.uid,
        reviewStartedAt: FieldValue.serverTimestamp(),
        reviewErrorCode: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  });

  if (decision === 'rejected') {
    const rejectionAuditRef = adminDb.collection('platformPlanAudit').doc();
    await rejectionAuditRef.set({
      appId: 'gimapp',
      gymId,
      requestId,
      adminUid: request.auth.uid,
      grantType: 'plan_request_rejection',
      previousPlan: String(gymSnapshot.data().plan || 'free').toLowerCase(),
      requestedPlan: requestData.requestedPlan || null,
      rejectionReason: rejectionReason || null,
      status: 'completed',
      createdAt: FieldValue.serverTimestamp(),
      completedAt: FieldValue.serverTimestamp(),
    }).catch((auditError) => {
      console.error('Plan request rejected but audit write failed', { gymId, code: auditError.code || 'unknown' });
    });
    return { success: true, gymId, requestId, status: 'rejected' };
  }

  const requestedPlan = String(requestData.requestedPlan || '').toLowerCase();
  if (!['pro', 'gold'].includes(requestedPlan)) {
    await requestRef.update({ status: 'pending', reviewErrorCode: 'invalid-plan', updatedAt: FieldValue.serverTimestamp() });
    throw new HttpsError('failed-precondition', 'La solicitud contiene un plan no válido.');
  }

  const currentPlan = String(gymSnapshot.data().plan || 'free').toLowerCase();
  const planRank = { free: 0, pro: 1, gold: 2 };
  if (requestedPlan !== currentPlan && !(planRank[requestedPlan] > planRank[currentPlan])) {
    const message = `El plan actual ya es ${currentPlan.toUpperCase()} y no corresponde activar ${requestedPlan.toUpperCase()} desde esta solicitud.`;
    await requestRef.update({
      status: 'rejected',
      rejectionReason: message,
      reviewedBy: request.auth.uid,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await adminDb.collection('platformPlanAudit').doc().set({
      appId: 'gimapp',
      gymId,
      requestId,
      adminUid: request.auth.uid,
      grantType: 'plan_request_superseded',
      previousPlan: currentPlan,
      requestedPlan,
      rejectionReason: message,
      status: 'completed',
      createdAt: FieldValue.serverTimestamp(),
      completedAt: FieldValue.serverTimestamp(),
    }).catch((auditError) => {
      console.error('Superseded plan request audit failed', { gymId, code: auditError.code || 'unknown' });
    });
    return { success: true, gymId, requestId, status: 'rejected' };
  }

  try {
    const planResult = await syncGymPlan({
      gymId,
      plan: requestedPlan,
      adminUid: request.auth.uid,
      grantType: 'plan_request_approval',
      requestId,
      expectedCurrentPlan: currentPlan,
    });
    await requestRef.update({
      status: 'approved',
      approvedPlan: requestedPlan,
      reviewedBy: request.auth.uid,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      reviewErrorCode: null,
    });
    return { success: true, gymId, requestId, status: 'approved', plan: planResult.plan };
  } catch (error) {
    await requestRef.update({
      status: 'pending',
      reviewErrorCode: error.code || 'unknown',
      reviewStartedAt: null,
      updatedAt: FieldValue.serverTimestamp(),
    }).catch(() => undefined);
    if (error instanceof HttpsError) throw error;
    throw new HttpsError('internal', 'No se pudo aprobar la solicitud. Revisá la auditoría antes de reintentar.');
  }
});
