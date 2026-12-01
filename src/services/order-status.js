const allowedPrevious = {
  PREPARING: ['NEW'],
  COMPLETED: ['PREPARING'],
  CANCELLED: ['NEW', 'PREPARING'],
};

export function previousStatuses(nextStatus) {
  return allowedPrevious[nextStatus] ?? [];
}
