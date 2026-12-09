/**
 * Spreadsheet-style row labels: 0 → A, 25 → Z, 26 → AA, 27 → AB, ...
 * (bijective base-26, so there is no "zero" letter).
 */
export function rowLabel(index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`Row index must be a non-negative integer, got ${index}`);
  }
  let label = '';
  let n = index + 1;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}
