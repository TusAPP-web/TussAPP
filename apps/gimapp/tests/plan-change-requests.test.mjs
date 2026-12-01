import { after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';

const testEnv = await initializeTestEnvironment({
  projectId: 'demo-gimapp-plan-change',
  firestore: { rules: readFileSync('../firestore.rules', 'utf8') },
});

after(async () => {
  await testEnv.cleanup();
});

test('owner may request an upgrade, but cannot change the plan or act as another gym owner', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'gyms/gym-plan-test'), {
      name: 'Gimnasio de prueba',
      ownerUid: 'owner-1',
      plan: 'free',
      status: 'active',
    });
    await setDoc(doc(db, 'gyms/gym-plan-test/team/owner-1'), {
      uid: 'owner-1',
      role: 'owner',
      active: true,
    });
    await setDoc(doc(db, 'gyms/gym-plan-pro-test'), {
      name: 'Gimnasio Pro de prueba',
      ownerUid: 'owner-pro',
      plan: 'pro',
      status: 'active',
    });
    await setDoc(doc(db, 'gyms/gym-plan-pro-test/team/owner-pro'), {
      uid: 'owner-pro',
      role: 'owner',
      active: true,
    });
  });

  const ownerDb = testEnv.authenticatedContext('owner-1').firestore();
  const ownerRequestRef = doc(ownerDb, 'gyms/gym-plan-test/planChangeRequests/owner-1');
  await assertSucceeds(setDoc(ownerRequestRef, {
    requestedBy: 'owner-1',
    currentPlan: 'free',
    requestedPlan: 'pro',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(getDoc(ownerRequestRef));
  await assertFails(setDoc(ownerRequestRef, {
    requestedBy: 'owner-1',
    currentPlan: 'free',
    requestedPlan: 'gold',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }, { merge: true }));

  const outsiderDb = testEnv.authenticatedContext('outsider').firestore();
  await assertFails(getDoc(doc(outsiderDb, 'gyms/gym-plan-test/planChangeRequests/owner-1')));
  await assertFails(setDoc(doc(outsiderDb, 'gyms/gym-plan-test/planChangeRequests/outsider'), {
    requestedBy: 'outsider',
    currentPlan: 'free',
    requestedPlan: 'gold',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));

  await assertFails(updateDoc(doc(ownerDb, 'gyms/gym-plan-test'), { plan: 'gold' }));

  const proOwnerDb = testEnv.authenticatedContext('owner-pro').firestore();
  await assertFails(setDoc(doc(proOwnerDb, 'gyms/gym-plan-pro-test/planChangeRequests/owner-pro'), {
    requestedBy: 'owner-pro',
    currentPlan: 'pro',
    requestedPlan: 'free',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'gyms/gym-plan-test/planChangeRequests/owner-1'), {
      status: 'rejected',
      rejectionReason: 'Revisar datos del gimnasio',
      reviewedBy: 'platform-admin',
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  await assertSucceeds(setDoc(ownerRequestRef, {
    requestedBy: 'owner-1',
    currentPlan: 'free',
    requestedPlan: 'gold',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    rejectionReason: null,
  }, { merge: true }));

  const refreshed = await assertSucceeds(getDoc(ownerRequestRef));
  if (refreshed.data().requestedPlan !== 'gold' || refreshed.data().status !== 'pending') {
    throw new Error('La solicitud no se volvió a registrar correctamente después del rechazo.');
  }
});
