/**
 * Escapes user input so it matches literally inside a RegExp. Search terms come
 * straight from the query string, so without this `.*` or `(a+)+` would be
 * interpreted as patterns (and could be used for ReDoS).
 */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}
