/** Escape user input for literal use inside a MongoDB `$regex`, so a caller cannot send a pattern (broken or slow, e.g. `(a+)+$`). */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
