const PRO_ACCOUNT_LIMIT = 3;

function countReservedSeats(activeMemberCount, pendingInvitations, now = Date.now()) {
  const validPending = pendingInvitations.filter((invitation) =>
    invitation.expiresAt?.toMillis?.() > now
  ).length;
  return activeMemberCount + validPending;
}

function proCapacityExceeded(currentPlan, requestedPlan, reservedSeats) {
  return requestedPlan === 'pro' && currentPlan !== 'pro' && reservedSeats > PRO_ACCOUNT_LIMIT;
}

module.exports = { PRO_ACCOUNT_LIMIT, countReservedSeats, proCapacityExceeded };
