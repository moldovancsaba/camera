/**
 * The e-mails another app may have camera send (app/api/internal/email/send): a closed list. The caller names a template and gives its data;
 * camera writes the subject and the text, so a caller cannot send words or links of its own.
 */
import { escapeHtml } from '@/lib/email/escape';

export interface RelayEmail {
  subject: string;
  html: string;
  text: string;
}

interface RelayTemplate {
  /** The setting with the addresses this template may go to (comma separated); null: the address the caller gives. */
  allowList: string | null;
  /** The e-mail for this data, or null when the data is not exactly what the template takes. */
  render: (data: unknown) => RelayEmail | null;
}

/** The value of `key` when `data` holds that one key and it fits. */
function only(data: unknown, key: string, fits: RegExp): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const entries = Object.entries(data);
  const [name, value] = entries[0] ?? [];
  return entries.length === 1 && name === key && typeof value === 'string' && fits.test(value) ? value : null;
}

const RELAY_TEMPLATES: Record<string, RelayTemplate> = {
  'messmass.email_selftest': {
    allowList: 'CAMERA_EMAIL_RELAY_SELFTEST_TO',
    render: (data) => {
      const environment = only(data, 'environment', /^[a-z0-9-]{1,40}$/);
      if (environment === null) return null;
      const line = `This is a test e-mail from messmass (${environment}). If you can read it, e-mails are working.`;
      return { subject: 'messmass e-mail check', html: `<h1>messmass e-mail check</h1><p>${escapeHtml(line)}</p>`, text: `messmass e-mail check\n\n${line}` };
    },
  },
  'messmass.password_regenerated': {
    allowList: null,
    render: (data) => {
      const password = only(data, 'password', /^(?:(?![<>])[\x21-\x7e]){8,128}$/);
      if (password === null) return null;
      const before = 'A new access password was made for your messmass account.';
      const after = 'Sign in with your e-mail address and this password. Do not share it with anyone.';
      return {
        subject: 'Your messmass access password was changed',
        html: `<h1>Your access password was changed</h1><p>${before}</p><p>Your new password: <code>${escapeHtml(password)}</code></p><p>${after}</p>`,
        text: `Your access password was changed\n\n${before}\n\nYour new password: ${password}\n\n${after}`,
      };
    },
  },
};

export const relayTemplate = (id: string): RelayTemplate | null => (Object.hasOwn(RELAY_TEMPLATES, id) ? RELAY_TEMPLATES[id] : null);

/** Whether the template may go to this address. An allow-list nobody has set yet does not stop it: the text is fixed. */
export function relayRecipientAllowed(template: Pick<RelayTemplate, 'allowList'>, to: string): boolean {
  const allowed = template.allowList ? (process.env[template.allowList] ?? '').split(',').map((address) => address.trim().toLowerCase()).filter(Boolean) : [];
  return allowed.length === 0 || allowed.includes(to.toLowerCase());
}
