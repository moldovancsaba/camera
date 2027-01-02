import { isUiLanguage, type UiLanguage } from '@/lib/i18n';
import { adminOperationText } from '@/lib/i18n/admin-operations';

/** Error texts with a changing part, as the server and the admin calls write them (review finding P-15). A text without one is in `admin-hu.ts`, like every other text. */
const HUNGARIAN: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:Request failed|The request failed) \((\d+)\)\.?$/, 'A kérés nem sikerült ($1).'],
  [/^Server error (\d+)$/, 'Kiszolgálóhiba ($1).'],
  [/^The upload failed \((\d+)\)$/, 'A feltöltés nem sikerült ($1).'],
  [/^(?:Image|File) must be under (\d+(?:\.\d+)?) MB$/, 'A fájl legfeljebb $1 MB lehet.'],
  [/^The file is too big: (.+) at most\.$/, 'A fájl túl nagy: legfeljebb $1 lehet.'],
  [/^Only (.+) files are allowed\.?$/, 'Csak ilyen fájl tölthető fel: $1.'],
  [/^An event can have at most (\d+) tracked links\.?$/, 'Egy eseményhez legfeljebb $1 mért link tartozhat.'],
  [/^(?:Partner-level .+|Partner (?:manager )?access|Event (?:manager )?access|Global admin access|Admin access|.*manager access.*) is required\b.*$/, 'Ehhez nincs jogosultságod.'],
  // "<what> not found": the names the server uses are listed in `admin-hu.ts`; the rest says it without the name.
  [/^[A-Z][\w -]* not found\.?$/, 'Nem található.'],
];

/** A text shown to an admin, in the admin's language: what we know is translated, an unknown text stays as the server sent it. */
export function adminMessageText(text: string, language: unknown): string {
  if (!isUiLanguage(language) || language === 'en') return text;
  const known = adminOperationText(text, language as UiLanguage);
  if (known !== text || language !== 'hu') return known;
  const pattern = HUNGARIAN.find(([expression]) => expression.test(text));
  return pattern ? text.replace(pattern[0], pattern[1]) : text;
}
