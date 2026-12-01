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

  const gymRef = gimappDb.collection('gyms').doc(gymId);
  const gymSnapshot = await gymRef.get();
  if (!gymSnapshot.exists) {
    throw new HttpsError('not-found', 'No se encontró ese gimnasio en GimAPP.');
  }

  const currentPlan = String(gymSnapshot.data().plan || 'free').toLowerCase();
  const auditRef = adminDb.collection('platformPlanAudit').doc();

  await auditRef.set({
    appId: 'gimapp',
    gymId,
    adminUid: request.auth.uid,
    previousPlan: currentPlan,
    requestedPlan: plan,
    status: 'started',
    createdAt: FieldValue.serverTimestamp(),
  });

  try {
    await gimappDb.runTransaction(async (transaction) => {
      const latest = await transaction.get(gymRef);
      if (!latest.exists) {
        throw new HttpsError('not-found', 'El gimnasio ya no existe.');
      }
      transaction.update(gymRef, {
        plan,
        planUpdatedAt: FieldValue.serverTimestamp(),
      });
    });

    await auditRef.update({
      status: 'completed',
      completedAt: FieldValue.serverTimestamp(),
    });

    return { success: true, gymId, previousPlan: currentPlan, plan };
  } catch (error) {
    await auditRef.update({
      status: 'failed',
      failureCode: error.code || 'unknown',
      completedAt: FieldValue.serverTimestamp(),
    }).catch(() => undefined);

    if (error instanceof HttpsError) throw error;
    console.error('setGymPlan failed', { gymId, code: error.code || 'unknown' });
    throw new HttpsError('internal', 'No se pudo actualizar el plan. No repitas la operación; revisá el registro de auditoría.');
  }
});
