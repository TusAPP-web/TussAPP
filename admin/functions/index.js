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
const PRO_ACCOUNT_LIMIT = 3;

function countReservedSeats(activeMemberCount, pendingInvitations, now = Date.now()) {
  const validPending = pendingInvitations.filter((invitation) =>
    invitation.expiresAt?.toMillis?.() > now
  ).length;
  return activeMemberCount + validPending;
}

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

async function syncGymPlan({ gymId, plan, adminUid }) {
  const gymRef = gimappDb.collection('gyms').doc(gymId);
  const gymSnapshot = await gymRef.get();
  if (!gymSnapshot.exists) {
    throw new HttpsError('not-found', 'No se encontró ese gimnasio en GimAPP.');
  }

  const localPlan = String(gymSnapshot.data().plan || 'free').toLowerCase();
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
    grantType: 'manual_admin',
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
      grantType: 'manual_admin',
      syncStatus: 'pending',
      updatedBy: adminUid,
      updatedAt: FieldValue.serverTimestamp(),
      ...(subscriptionSnapshot.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    }, { merge: true });

    await gimappDb.runTransaction(async (transaction) => {
      const [latest, activeMembers, pendingInvitations] = await Promise.all([
        transaction.get(gymRef),
        transaction.get(gymRef.collection('team').where('active', '==', true)),
        transaction.get(gymRef.collection('teamInvitations').where('status', '==', 'pending')),
      ]);
      if (!latest.exists) {
        throw new HttpsError('not-found', 'El gimnasio ya no existe.');
      }

      const currentPlan = String(latest.data().plan || 'free').toLowerCase();
      if (plan === 'pro' && currentPlan !== 'pro') {
        const reservedSeats = countReservedSeats(
          activeMembers.size,
          pendingInvitations.docs.map((document) => document.data())
        );
        if (reservedSeats > PRO_ACCOUNT_LIMIT) {
          throw new HttpsError(
            'failed-precondition',
            `No se puede cambiar a Pro: hay ${reservedSeats} cuentas activas o invitaciones vigentes. Pro permite hasta ${PRO_ACCOUNT_LIMIT} cuentas contando al dueño. Primero el dueño debe desactivar cuentas o revocar invitaciones.`,
            { reason: 'pro-account-capacity-exceeded', reservedSeats, limit: PRO_ACCOUNT_LIMIT }
          );
        }
      }

      transaction.update(gymRef, {
        plan,
        planExpiresAt: null,
        planSource: 'platform_admin',
        planGrantedBy: adminUid,
        planGrantReason: 'Asignado manualmente desde TusAPP Admin',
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
    if (error.code === 'failed-precondition' &&
        error.details?.reason === 'pro-account-capacity-exceeded') {
      // The plan was not changed in GimAPP. Keep the central record aligned
      // with the current local plan rather than leaving a failed PRO grant.
      await subscriptionRef.set({
        appId: 'gimapp',
        businessId: gymId,
        plan: previousPlan,
        accessStatus: 'active',
        grantType: 'manual_admin',
        syncStatus: 'synced',
        updatedBy: adminUid,
        updatedAt: FieldValue.serverTimestamp(),
        ...(subscriptionSnapshot.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
      }, { merge: true }).catch(() => undefined);
      await auditRef.update({
        status: 'rejected',
        failureCode: 'pro-account-capacity-exceeded',
        failureMessage: error.message,
        completedAt: FieldValue.serverTimestamp(),
      }).catch(() => undefined);
      throw error;
    }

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

