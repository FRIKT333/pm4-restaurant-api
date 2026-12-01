export function formatTotal(items) {
  const cents = items.reduce((sum, { unitPrice, quantity }) => {
    const unitCents = BigInt(unitPrice.toFixed(2).replace('.', ''));
    return sum + unitCents * BigInt(quantity);
  }, 0n);

  const fraction = (cents % 100n).toString().padStart(2, '0');
  return [cents / 100n, fraction].join('.');
}
