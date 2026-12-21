import { after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';

const testEnv = await initializeTestEnvironment({
  projectId: 'demo-gimapp-plan-change',
  firestore: { rules: readFileSync('../firestore.rules', 'utf8') },
});

after(async () => {
  await testEnv.cleanup();
});

test('el propietario no puede modificar el plan, pero sí editar los datos permitidos del gimnasio', async () => {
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
  });

  const ownerDb = testEnv.authenticatedContext('owner-1').firestore();
  const gymRef = doc(ownerDb, 'gyms/gym-plan-test');

  await assertSucceeds(updateDoc(gymRef, { name: 'Gimnasio actualizado' }));
  await assertFails(updateDoc(gymRef, { plan: 'gold' }));
  await assertFails(updateDoc(gymRef, { ownerUid: 'otro-usuario' }));
});
