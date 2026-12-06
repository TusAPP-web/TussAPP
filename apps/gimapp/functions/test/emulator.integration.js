const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

const projectId = 'demo-gimapp';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const functionsHost = '127.0.0.1:5001';
const region = 'southamerica-east1';
const app = initializeApp({ projectId }, 'gimapp-emulator-tests');
const db = getFirestore(app);
const base = 'http://' + functionsHost + '/' + projectId + '/' + region;

async function authUser(email) {
  const response = await fetch('http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'TestPassword123!', returnSecureToken: true }),
  });
  const body = await response.json();
  assert.equal(response.ok, true, JSON.stringify(body));
  return body;
}
async function verifyEmail(user) {
  await getAuth(app).updateUser(user.localId, { emailVerified: true });
  const signInResponse = await fetch('http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: 'TestPassword123!', returnSecureToken: true }),
  });
  const signedIn = await signInResponse.json();
  assert.equal(signInResponse.ok, true, JSON.stringify(signedIn));
  const claims = JSON.parse(Buffer.from(signedIn.idToken.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(claims.email_verified, true, JSON.stringify(claims));
  return signedIn;
}
async function call(name, token, data) {
  const response = await fetch(base + '/' + name, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ data }),
  });
  return { status: response.status, body: await response.json() };
}
async function seedGym(gymId, enabled = true) {
  await db.doc('gyms/' + gymId).set({
    status: 'active', clientRegistrationEnabled: enabled,
    privacyPolicyVersion: 'test-v1',
    scheduleTurns: [{ id: 'turn-1', capacity: 1, enrolled: 0 }],
  });
  await db.doc('publicCatalog/' + gymId).set({
    published: true, turns: [{ id: 'turn-1', capacity: 1, enrolled: 0 }],
  });
}
async function register(uidToken, gymId) {
  return call('registerClientProfile', uidToken, {
    gymId, firstName: 'Cliente', lastName: 'Prueba', phone: '3755123456',
    birthDate: '1990-01-01', privacyPolicyVersion: 'test-v1', consentAccepted: true,
  });
}

(async () => {
  try {
    await seedGym('gym-test');
    await seedGym('gym-disabled', false);
    await seedGym('gym-legacy', true);

    const userA = await authUser('a@example.test');
    const userB = await authUser('b@example.test');

    const [regA, regB] = await Promise.all([
      register(userA.idToken, 'gym-test'),
      register(userB.idToken, 'gym-test'),
    ]);
    assert.equal(regA.status, 200, JSON.stringify(regA.body));
    assert.equal(regB.status, 200, JSON.stringify(regB.body));

    const [enrollA, enrollB] = await Promise.all([
      call('enrollClientInTurn', userA.idToken, { gymId: 'gym-test', turnId: 'turn-1' }),
      call('enrollClientInTurn', userB.idToken, { gymId: 'gym-test', turnId: 'turn-1' }),
    ]);
    const outcomes = [enrollA, enrollB];
    assert.equal(outcomes.filter(x => x.status === 200 && x.body.result?.success).length, 1,
      JSON.stringify(outcomes));
    assert.equal(outcomes.filter(x => x.body.error?.status === 'RESOURCE_EXHAUSTED').length, 1,
      JSON.stringify(outcomes));

    const winner = enrollA.status === 200 ? userA : userB;
    const repeated = await call('enrollClientInTurn', winner.idToken, { gymId: 'gym-test', turnId: 'turn-1' });
    assert.equal(repeated.status, 200, JSON.stringify(repeated.body));
    assert.equal(repeated.body.result?.alreadyEnrolled, true, JSON.stringify(repeated.body));

    const counter = await db.doc('gyms/gym-test/turnEnrollment/turn-1').get();
    assert.equal(counter.data()?.enrolled, 1);
    const memberships = await db.collection('gyms/gym-test/turnEnrollment/turn-1/members').get();
    assert.equal(memberships.size, 1);
    const assigned = await db.collection('gyms/gym-test/clients').where('assignedTurnIds', 'array-contains', 'turn-1').get();
    assert.equal(assigned.size, 1);

    const legacyClient = await authUser('legacy-client@example.test');
    const owner = await authUser('owner@example.test');
    await db.doc('gyms/gym-legacy/team/' + owner.localId).set({
      uid: owner.localId, role: 'owner', active: true,
    });
    await db.doc('gyms/gym-legacy/requests/' + legacyClient.localId).set({
      clientUid: legacyClient.localId, firstName: 'Legado', lastName: 'Prueba',
      phone: '3755123456', email: 'legacy-client@example.test',
      requestedTurnIds: ['turn-1'], status: 'pending',
    });
    const forbiddenApproval = await call('approveClientRequest', userA.idToken, {
      gymId: 'gym-legacy', requestId: legacyClient.localId,
    });
    assert.equal(forbiddenApproval.body.error?.status, 'PERMISSION_DENIED', JSON.stringify(forbiddenApproval.body));
    const approval = await call('approveClientRequest', owner.idToken, {
      gymId: 'gym-legacy', requestId: legacyClient.localId,
    });
    assert.equal(approval.status, 200, JSON.stringify(approval.body));
    assert.deepEqual(approval.body.result?.assignedTurnIds, ['turn-1']);
    const legacyCounter = await db.doc('gyms/gym-legacy/turnEnrollment/turn-1').get();
    assert.equal(legacyCounter.data()?.enrolled, 1);
    const legacyMembership = await db.doc('gyms/gym-legacy/turnEnrollment/turn-1/members/' + legacyClient.localId).get();
    assert.equal(legacyMembership.exists, true);
    const legacyRequest = await db.doc('gyms/gym-legacy/requests/' + legacyClient.localId).get();
    assert.equal(legacyRequest.data()?.status, 'approved');

    const disabledUser = await authUser('disabled@example.test');
    const disabled = await register(disabledUser.idToken, 'gym-disabled');
    assert.equal(disabled.body.error?.status, 'FAILED_PRECONDITION', JSON.stringify(disabled.body));

    // Invitaciones, cupos Pro, permisos por empleado y usuarios ilimitados Gold.
    const teamOwner = await authUser('team-owner@example.test');
    await db.doc('gyms/gym-team-pro').set({
      ownerUid: teamOwner.localId, name: 'Gimnasio Pro Equipo',
      status: 'active', plan: 'pro',
      scheduleTurns: [
        { id: 'turn-morning', day: 'Lunes', start: '08:00', end: '09:00', discipline: 'Funcional' },
        { id: 'turn-evening', day: 'Lunes', start: '19:00', end: '20:00', discipline: 'Yoga' },
      ],
    });
    await db.doc('gyms/gym-team-pro/team/' + teamOwner.localId).set({
      uid: teamOwner.localId, name: 'Dueño', email: 'team-owner@example.test',
      role: 'owner', active: true, createdAt: FieldValue.serverTimestamp(),
    });
    const basicEmployeePermissions = {
      viewSchedule: true, viewClients: true, viewRequests: true, takeAttendance: true,
    };
    // Dos invitaciones simultáneas no pueden superar el límite Pro de tres cuentas.
    const concurrentOwner = await authUser('concurrent-owner@example.test');
    await db.doc('gyms/gym-team-pro-concurrent').set({
      ownerUid: concurrentOwner.localId, name: 'Gimnasio Pro Concurrencia',
      status: 'active', plan: 'pro', scheduleTurns: [],
    });
    await db.doc('gyms/gym-team-pro-concurrent/team/' + concurrentOwner.localId).set({
      uid: concurrentOwner.localId, name: 'Dueño', email: 'concurrent-owner@example.test',
      role: 'owner', active: true,
    });
    await db.doc('gyms/gym-team-pro-concurrent/team/existing-employee').set({
      uid: 'existing-employee', name: 'Empleado existente',
      email: 'existing-employee@example.test', role: 'staff', active: true,
    });
    const concurrentInvites = await Promise.all([
      call('createTeamInvitation', concurrentOwner.idToken, {
        gymId: 'gym-team-pro-concurrent', name: 'Concurrente A',
        email: 'concurrent-a@example.test', permissions: basicEmployeePermissions,
        assignedTurnIds: [],
      }),
      call('createTeamInvitation', concurrentOwner.idToken, {
        gymId: 'gym-team-pro-concurrent', name: 'Concurrente B',
        email: 'concurrent-b@example.test', permissions: basicEmployeePermissions,
        assignedTurnIds: [],
      }),
    ]);
    assert.equal(concurrentInvites.filter(item => item.status === 200).length, 1,
      JSON.stringify(concurrentInvites));
    assert.equal(concurrentInvites.filter(item => item.body.error?.status === 'RESOURCE_EXHAUSTED').length, 1,
      JSON.stringify(concurrentInvites));
    const reservedInvitations = await db.collection('gyms/gym-team-pro-concurrent/teamInvitations')
      .where('status', '==', 'pending').get();
    assert.equal(reservedInvitations.size, 1, 'Solo debe quedar una invitación reservando el tercer cupo Pro.');

    const inviteOne = await call('createTeamInvitation', teamOwner.idToken, {
      gymId: 'gym-team-pro', name: 'Empleado Uno', email: 'employee-one@example.test',
      permissions: basicEmployeePermissions, assignedTurnIds: ['turn-morning'],
    });
    assert.equal(inviteOne.status, 200, JSON.stringify(inviteOne.body));
    const duplicateEmployeeInvite = await call('createTeamInvitation', teamOwner.idToken, {
      gymId: 'gym-team-pro', name: 'Empleado Uno duplicado', email: 'employee-one@example.test',
      permissions: basicEmployeePermissions, assignedTurnIds: ['turn-morning'],
    });
    assert.equal(duplicateEmployeeInvite.body.error?.status, 'ALREADY_EXISTS', JSON.stringify(duplicateEmployeeInvite.body));
    const inviteTwo = await call('createTeamInvitation', teamOwner.idToken, {
      gymId: 'gym-team-pro', name: 'Empleado Dos', email: 'employee-two@example.test',
      permissions: basicEmployeePermissions, assignedTurnIds: ['turn-morning'],
    });
    assert.equal(inviteTwo.status, 200, JSON.stringify(inviteTwo.body));
    const inviteThree = await call('createTeamInvitation', teamOwner.idToken, {
      gymId: 'gym-team-pro', name: 'Empleado Tres', email: 'employee-three@example.test',
      permissions: basicEmployeePermissions, assignedTurnIds: ['turn-morning'],
    });
    assert.equal(inviteThree.body.error?.status, 'RESOURCE_EXHAUSTED', JSON.stringify(inviteThree.body));
    const goldPermissionOnPro = await call('createTeamInvitation', teamOwner.idToken, {
      gymId: 'gym-team-pro', name: 'Empleado Gold', email: 'employee-gold@example.test',
      permissions: { ...basicEmployeePermissions, manageSchedule: true },
      assignedTurnIds: ['turn-morning'],
    });
    assert.equal(goldPermissionOnPro.body.error?.status, 'FAILED_PRECONDITION', JSON.stringify(goldPermissionOnPro.body));
    const employeeOne = await authUser('employee-one@example.test');
    const verifiedEmployeeOne = await verifyEmail(employeeOne);
    const wrongEmployee = await authUser('wrong-employee@example.test');
    const verifiedWrongEmployee = await verifyEmail(wrongEmployee);
    const wrongAcceptance = await call('acceptTeamInvitation', verifiedWrongEmployee.idToken, {
      gymId: 'gym-team-pro', invitationId: inviteOne.body.result.invitationId,
    });
    assert.equal(wrongAcceptance.body.error?.status, 'PERMISSION_DENIED', JSON.stringify(wrongAcceptance.body));
    const acceptedEmployee = await call('acceptTeamInvitation', verifiedEmployeeOne.idToken, {
      gymId: 'gym-team-pro', invitationId: inviteOne.body.result.invitationId,
    });
    assert.equal(acceptedEmployee.status, 200, JSON.stringify(acceptedEmployee.body));
    const employeeRecord = await db.doc('gyms/gym-team-pro/team/' + employeeOne.localId).get();
    assert.equal(employeeRecord.data()?.role, 'staff');
    assert.deepEqual(employeeRecord.data()?.assignedTurnIds, ['turn-morning']);
    assert.equal(employeeRecord.data()?.permissions?.takeAttendance, true);
    const employeeProfile = await db.doc('users/' + employeeOne.localId).get();
    assert.equal(employeeProfile.data()?.currentGymId, 'gym-team-pro');
    const employeeWorkspace = await call('getGymWorkspace', verifiedEmployeeOne.idToken, { gymId: 'gym-team-pro' });
    assert.equal(employeeWorkspace.status, 200, JSON.stringify(employeeWorkspace.body));
    assert.deepEqual(employeeWorkspace.body.result?.catalog?.turns.map(turn => turn.id), ['turn-morning']);
    const forbiddenPermissionUpdate = await call('updateTeamMember', teamOwner.idToken, {
      gymId: 'gym-team-pro', memberUid: employeeOne.localId,
      permissions: { ...basicEmployeePermissions, manageSchedule: true },
      assignedTurnIds: ['turn-morning'],
    });
    assert.equal(forbiddenPermissionUpdate.body.error?.status, 'FAILED_PRECONDITION', JSON.stringify(forbiddenPermissionUpdate.body));

    const freeTeamOwner = await authUser('free-team-owner@example.test');
    const freeTeamEmployee = await authUser('free-team-employee@example.test');
    await db.doc('gyms/gym-team-free').set({
      ownerUid: freeTeamOwner.localId, name: 'Gimnasio Free Equipo',
      status: 'active', plan: 'free',
      scheduleTurns: [{ id: 'turn-free', day: 'Viernes', start: '10:00', end: '11:00', discipline: 'Movilidad', capacity: 1 }],
    });
    await db.doc('gyms/gym-team-free/team/' + freeTeamOwner.localId).set({
      uid: freeTeamOwner.localId, role: 'owner', active: true,
    });
    await db.doc('gyms/gym-team-free/team/' + freeTeamEmployee.localId).set({
      uid: freeTeamEmployee.localId, role: 'staff', active: true,
      permissions: { viewSchedule: true }, assignedTurnIds: ['turn-free'],
    });
    const freeEmployeeWorkspace = await call('getGymWorkspace', freeTeamEmployee.idToken, { gymId: 'gym-team-free' });
    assert.equal(freeEmployeeWorkspace.body.error?.status, 'PERMISSION_DENIED', JSON.stringify(freeEmployeeWorkspace.body));
    const freeOwnerWorkspace = await call('getGymWorkspace', freeTeamOwner.idToken, { gymId: 'gym-team-free' });
    assert.equal(freeOwnerWorkspace.status, 200, JSON.stringify(freeOwnerWorkspace.body));

    const teamGoldOwner = await authUser('team-gold-owner@example.test');
    await db.doc('gyms/gym-team-gold').set({
      ownerUid: teamGoldOwner.localId, name: 'Gimnasio Gold Equipo',
      status: 'active', plan: 'gold',
      scheduleTurns: [{ id: 'turn-gold', day: 'Martes', start: '09:00', end: '10:00', discipline: 'Yoga', capacity: 5, enrolled: 1 }, { id: 'turn-overcapacity', day: 'Viernes', start: '11:00', end: '12:00', discipline: 'Prueba cupo', capacity: 6, enrolled: 8 }],
    });
    await db.doc('gyms/gym-team-gold/team/' + teamGoldOwner.localId).set({
      uid: teamGoldOwner.localId, name: 'Dueño Gold', email: 'team-gold-owner@example.test',
      role: 'owner', active: true, createdAt: FieldValue.serverTimestamp(),
    });
    await db.doc('publicCatalog/gym-team-gold').set({
      published: true, gymName: 'Gimnasio Gold Equipo',
      turns: [{ id: 'turn-gold', day: 'Martes', start: '09:00', end: '10:00', discipline: 'Yoga', capacity: 5, enrolled: 1 }, { id: 'turn-overcapacity', day: 'Viernes', start: '11:00', end: '12:00', discipline: 'Prueba cupo', capacity: 6, enrolled: 8 }],
    });

    // Regresión: una asignación ya excedida (8 clientes para cupo 6) no admite otro cliente.
    await db.doc('gyms/gym-team-gold/turnEnrollment/turn-overcapacity').set({
      turnId: 'turn-overcapacity', enrolled: 8, capacity: 6,
    });
    for (let i = 1; i <= 8; i++) {
      await db.doc('gyms/gym-team-gold/clients/overcapacity-' + i).set({
        clientUid: 'overcapacity-' + i, firstName: 'Cliente', lastName: String(i),
        assignedTurnIds: ['turn-overcapacity'], status: 'active',
      });
    }
    await db.doc('gyms/gym-team-gold/clients/client-overcapacity-target').set({
      clientUid: 'client-overcapacity-target', firstName: 'Cliente nuevo', lastName: 'Prueba',
      assignedTurnIds: [], status: 'active',
    });
    const overcapacityAssignment = await call('assignClientToTurn', teamGoldOwner.idToken, {
      gymId: 'gym-team-gold', clientUid: 'client-overcapacity-target', turnId: 'turn-overcapacity',
    });
    assert.equal(overcapacityAssignment.body.error?.status, 'RESOURCE_EXHAUSTED',
      JSON.stringify(overcapacityAssignment.body));
    assert.deepEqual((await db.doc('gyms/gym-team-gold/clients/client-overcapacity-target').get()).data()?.assignedTurnIds, []);
    assert.equal((await db.doc('gyms/gym-team-gold/turnEnrollment/turn-overcapacity').get()).data()?.enrolled, 8);

    await db.doc('gyms/gym-team-gold/clients/client-to-assign').set({
      clientUid: 'client-to-assign', displayId: 'CL-ASSIGN',
      firstName: 'Para', lastName: 'Asignar', assignedTurnIds: [], status: 'active',
    });
    await db.doc('gyms/gym-team-gold/clients/client-turn-gold').set({
      clientUid: 'client-turn-gold', firstName: 'Asignado', lastName: 'Gold',
      assignedTurnIds: ['turn-gold', 'turn-other'], status: 'active', phone: '3755000000',
    });
    await db.doc('gyms/gym-team-gold/clients/client-other-turn').set({
      clientUid: 'client-other-turn', firstName: 'No', lastName: 'Asignado',
      assignedTurnIds: ['turn-other'], status: 'active', phone: '3755111111',
    });
    const assignedFromPanel = await call('assignClientToTurn', teamGoldOwner.idToken, {
      gymId: 'gym-team-gold', clientUid: 'client-to-assign', turnId: 'turn-gold',
    });
    assert.equal(assignedFromPanel.status, 200, JSON.stringify(assignedFromPanel.body));
    assert.deepEqual(assignedFromPanel.body.result?.assignedTurnIds, ['turn-gold']);
    const assignedClient = await db.doc('gyms/gym-team-gold/clients/client-to-assign').get();
    assert.deepEqual(assignedClient.data()?.assignedTurnIds, ['turn-gold']);
    const attendanceStaff = await authUser('gold-attendance-only@example.test');
    await db.doc('gyms/gym-team-gold/team/' + attendanceStaff.localId).set({
      uid: attendanceStaff.localId, name: 'Asistencia', role: 'staff', active: true,
      permissions: { takeAttendance: true }, assignedTurnIds: ['turn-gold'],
    });
// Ficha de cliente e historial: datos completos solo con permiso de Clientes;
    // asistencia de empleados limitada a sus turnos asignados.
    await db.doc('gyms/gym-team-gold/attendance/2026-11-27_turn-gold_client-turn-gold').set({
      clientUid: 'client-turn-gold', trainerUid: teamGoldOwner.localId,
      turnId: 'turn-gold', date: '2026-11-27', status: 'present',
      updatedAt: FieldValue.serverTimestamp(),
    });
    await db.doc('gyms/gym-team-gold/attendance/2026-11-26_turn-other_client-turn-gold').set({
      clientUid: 'client-turn-gold', trainerUid: teamGoldOwner.localId,
      turnId: 'turn-other', date: '2026-11-26', status: 'absent',
      updatedAt: FieldValue.serverTimestamp(),
    });
    const ownerClientProfile = await call('getClientProfile', teamGoldOwner.idToken, {
      gymId: 'gym-team-gold', clientUid: 'client-turn-gold',
    });
    assert.equal(ownerClientProfile.status, 200, JSON.stringify(ownerClientProfile.body));
    assert.equal(ownerClientProfile.body.result?.client?.phone, '3755000000');
    assert.equal(ownerClientProfile.body.result?.attendanceHistory?.length, 2);
    assert.deepEqual(ownerClientProfile.body.result.attendanceHistory.map(item => item.status), ['present', 'absent']);

    const profileViewer = await authUser('client-profile-viewer@example.test');
    await db.doc('gyms/gym-team-gold/team/' + profileViewer.localId).set({
      uid: profileViewer.localId, name: 'Consulta clientes', role: 'staff', active: true,
      permissions: { viewClients: true, takeAttendance: true }, assignedTurnIds: ['turn-gold'],
    });
    const scopedClientProfile = await call('getClientProfile', profileViewer.idToken, {
      gymId: 'gym-team-gold', clientUid: 'client-turn-gold',
    });
    assert.equal(scopedClientProfile.status, 200, JSON.stringify(scopedClientProfile.body));
    assert.deepEqual(scopedClientProfile.body.result.attendanceHistory.map(item => item.turnId), ['turn-gold'],
      'El historial del empleado solo incluye turnos que tiene asignados.');
    const attendanceOnlyProfile = await call('getClientProfile', attendanceStaff.idToken, {
      gymId: 'gym-team-gold', clientUid: 'client-turn-gold',
    });
    assert.equal(attendanceOnlyProfile.body.error?.status, 'PERMISSION_DENIED',
      'El permiso de asistencia no habilita la consulta de datos personales de la ficha.');

    const profileReader = await authUser('client-profile-reader@example.test');
    await db.doc('gyms/gym-team-gold/team/' + profileReader.localId).set({
      uid: profileReader.localId, name: 'Solo consulta', role: 'staff', active: true,
      permissions: { viewClients: true }, assignedTurnIds: [],
    });
    const noAttendanceProfile = await call('getClientProfile', profileReader.idToken, {
      gymId: 'gym-team-gold', clientUid: 'client-turn-gold',
    });
    assert.equal(noAttendanceProfile.status, 200, JSON.stringify(noAttendanceProfile.body));
    assert.equal(noAttendanceProfile.body.result?.attendanceAllowed, false);
    assert.deepEqual(noAttendanceProfile.body.result?.attendanceHistory, []);

    console.log('PASS: ficha de cliente, historial y límites de permisos verificados en Emulator.');
    assert.equal((await db.doc('gyms/gym-team-gold/turnEnrollment/turn-gold').get()).data()?.enrolled, 2);
    await db.doc('gyms/gym-team-free/clients/client-to-assign').set({
      clientUid: 'client-to-assign', displayId: 'CL-FREE', firstName: 'Ficha', lastName: 'Free',
      assignedTurnIds: [], status: 'active',
    });
    await db.doc('publicCatalog/gym-team-free').set({ published: false, turns: [], turnIds: [] });
    const freeAssignment = await call('assignClientToTurn', freeTeamOwner.idToken, {
      gymId: 'gym-team-free', clientUid: 'client-to-assign', turnId: 'turn-free',
    });
    assert.equal(freeAssignment.status, 200, JSON.stringify(freeAssignment.body));
    assert.deepEqual(freeAssignment.body.result?.assignedTurnIds, ['turn-free']);
    assert.deepEqual((await db.doc('gyms/gym-team-free/clients/client-to-assign').get()).data()?.assignedTurnIds, ['turn-free']);
    assert.equal((await db.doc('gyms/gym-team-free/turnEnrollment/turn-free').get()).data()?.enrolled, 1);
    const freeAssignmentHistory = await db.collection('gyms/gym-team-free/clientAssignmentHistory').where('clientUid', '==', 'client-to-assign').get();
    assert.equal(freeAssignmentHistory.size, 1);
    assert.equal(freeAssignmentHistory.docs[0].data()?.action, 'assigned');
    const repeatFreeAssignment = await call('assignClientToTurn', freeTeamOwner.idToken, {
      gymId: 'gym-team-free', clientUid: 'client-to-assign', turnId: 'turn-free',
    });
    assert.equal(repeatFreeAssignment.status, 200, JSON.stringify(repeatFreeAssignment.body));
    assert.equal(repeatFreeAssignment.body.result?.alreadyAssigned, true);
    const freeOverCapacityClient = 'client-free-over-cap';
    await db.doc('gyms/gym-team-free/clients/' + freeOverCapacityClient).set({
      clientUid: freeOverCapacityClient, firstName: 'Cupo', lastName: 'Excedido',
      assignedTurnIds: [], status: 'active',
    });
    const freeOverCapacity = await call('assignClientToTurn', freeTeamOwner.idToken, {
      gymId: 'gym-team-free', clientUid: freeOverCapacityClient, turnId: 'turn-free',
    });
    assert.equal(freeOverCapacity.body.error?.status, 'RESOURCE_EXHAUSTED', JSON.stringify(freeOverCapacity.body));
    assert.deepEqual((await db.doc('gyms/gym-team-free/clients/' + freeOverCapacityClient).get()).data()?.assignedTurnIds, []);
    assert.equal((await db.doc('gyms/gym-team-free/turnEnrollment/turn-free').get()).data()?.enrolled, 1);
    const attendanceWorkspace = await call('getGymWorkspace', attendanceStaff.idToken, { gymId: 'gym-team-gold' });
    assert.equal(attendanceWorkspace.status, 200, JSON.stringify(attendanceWorkspace.body));
    const attendanceClients = attendanceWorkspace.body.result?.clients || [];
    assert.deepEqual(attendanceClients.map(client => client.id), ['client-to-assign', 'client-turn-gold']);
    const attendanceClient = attendanceClients.find(client => client.id === 'client-turn-gold');
    assert.equal(attendanceClient?.clientUid, 'client-turn-gold',
      'La lista de asistencia incluye el identificador que usa el registro de asistencia.');
    assert.deepEqual(attendanceClient?.assignedTurnIds, ['turn-gold'],
      'La lista de asistencia solo incluye turnos asignados al empleado.');
    attendanceClients.forEach(client => {
      assert.equal('phone' in client, false, 'El rol de asistencia no recibe datos de contacto.');
      assert.deepEqual(Object.keys(client).sort(),
        ['id', 'clientUid', 'displayId', 'firstName', 'lastName', 'status', 'assignedTurnIds'].sort(),
        'El rol de asistencia solo recibe los campos necesarios para identificar y marcar asistencia.');
    });

        for (let i = 1; i <= 5; i++) {
      const goldInvite = await call('createTeamInvitation', teamGoldOwner.idToken, {
        gymId: 'gym-team-gold', name: 'Gold ' + i, email: 'gold-' + i + '@example.test',
        permissions: { ...basicEmployeePermissions, approveRequests: true, manageSchedule: true, manageClients: true, manageCatalog: true },
        assignedTurnIds: ['turn-gold'],
      });
      assert.equal(goldInvite.status, 200, JSON.stringify(goldInvite.body));
    }
    const goldTeam = await call('listTeam', teamGoldOwner.idToken, { gymId: 'gym-team-gold' });
    assert.equal(goldTeam.status, 200, JSON.stringify(goldTeam.body));
    assert.equal(goldTeam.body.result?.invitations?.length, 5);

    const invalidId = await call('enrollClientInTurn', winner.idToken, { gymId: '../bad', turnId: 'turn-1' });
    assert.equal(invalidId.body.error?.status, 'INVALID_ARGUMENT', JSON.stringify(invalidId.body));

    console.log('PASS: registro, altas deshabilitadas, inscripción concurrente/cupo único, contador, membresía, idempotencia y aprobación legacy autorizada con cupos transaccionales.');
  } finally {
    await deleteApp(app);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
