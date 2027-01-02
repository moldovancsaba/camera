/** The name shown with a photo on a public page: one the person gave, never an e-mail address and never a word the system wrote. The stored names stay as they are. */
const EMAIL = /[^\s@]+@[^\s@]+/;
const NOT_A_NAME = new Set(['NO USER', 'REGISTERED USER', 'ANONYMOUS', 'ANONYMOUS USER']);
const MAX_LENGTH = 60;

export function displayNameOf(row: Record<string, unknown>): string | null {
  const contact = row.guestContact as { name?: unknown } | null | undefined;
  const typed = row.userInfo as { name?: unknown } | null | undefined;
  for (const candidate of [contact?.name, typed?.name, row.userName]) {
    if (typeof candidate !== 'string') continue;
    const name = candidate.trim();
    if (name && !EMAIL.test(name) && !NOT_A_NAME.has(name.toUpperCase())) return name.slice(0, MAX_LENGTH);
  }
  return null;
}
