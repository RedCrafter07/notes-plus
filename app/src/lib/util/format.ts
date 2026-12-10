/** A size for display: "4", or "2.5" for a fractional one. */
export function formatSize(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

const BYTE_UNITS = ["B", "KB", "MB", "GB"] as const;

/**
 * A byte count for display in binary steps: "512 B", "12 KB", "1.5 MB".
 * One decimal below 10 of a unit, whole numbers above. Accepts the strings
 * the backend sends for u64 values.
 */
export function formatBytes(bytes: number | string): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "unknown size";
  if (n < 1023.5) return `${Math.round(n)} B`;
  let value = n;
  let unit = 0;
  // Move up before a rounded value would read 1024 of the smaller unit.
  while (value >= 1023.5 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = value < 10 ? value.toFixed(1).replace(/\.0$/, "") : String(Math.round(value));
  return `${text} ${BYTE_UNITS[unit]}`;
}
