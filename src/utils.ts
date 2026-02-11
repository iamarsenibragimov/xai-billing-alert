/** Format a dollar amount for display */
export function fmt(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/** Mask an API key for display: show first 8 and last 4 chars */
export function maskKey(key: string): string {
  if (key.length <= 16) return key.slice(0, 4) + "****";
  return key.slice(0, 8) + "..." + key.slice(-4);
}
