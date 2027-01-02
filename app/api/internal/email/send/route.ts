/**
 * POST /api/internal/email/send
 *
 * Shared e-mail service for messmass. Camera is the ONE place in the SEYU stack with an e-mail provider and a verified sending domain;
 * messmass calls this endpoint instead of keeping a provider of its own. The sender is always camera's own domain.
 *
 * Auth: messmass's e-mail secret (lib/messmass/internal.ts).
 *
 * Body: { template, to, data }: one of the templates of lib/email/relay-templates.ts. Camera writes the subject and the text.
 * Until messmass sends that form, its present one still works: { to, subject, html, text?, fromName?, fromLocalPart? }. Each such call
 * logs `camera.email_relay.legacy_body`; when none is left, LEGACY_BODY_ACCEPTED goes to false.
 *
 * Response: { sent: true, messageId } | { sent: false, error } -- always 200 when the request itself was well-formed; "sent: false"
 * means the provider refused or isn't configured, which callers treat as a soft failure. The log never holds an address, a subject or data.
 */

import { NextRequest } from 'next/server';
import { apiBadRequest, apiForbidden, apiSuccess, checkRateLimit, RATE_LIMITS, withErrorHandler } from '@/lib/api';
import { assertMessmassCapability } from '@/lib/messmass/internal';
import { sanitizeEmail } from '@/lib/security/sanitize';
import { getVerifiedSendingDomain, sendEmail, type SendEmailInput } from '@/lib/email/send';
import { relayRecipientAllowed, relayTemplate } from '@/lib/email/relay-templates';
import { logInfo, logWarn } from '@/lib/observability/logger';

const LEGACY_BODY_ACCEPTED = true;
const CALLER = 'messmass';

function escapeQuotes(value: string): string {
  return value.replace(/["\\]/g, (char) => `\\${char}`);
}

function buildFrom(fromName?: unknown, fromLocalPart?: unknown): string | undefined {
  const domain = getVerifiedSendingDomain();
  if (!domain) return undefined;

  const name = (typeof fromName === 'string' && fromName.trim() ? fromName.trim() : CALLER).slice(0, 80);
  const rawLocalPart = typeof fromLocalPart === 'string' ? fromLocalPart.trim() : '';
  const localPart = /^[a-zA-Z0-9._-]+$/.test(rawLocalPart) ? rawLocalPart : 'notifications';

  return `"${escapeQuotes(name)}" <${localPart}@${domain}>`;
}

function refused(template: string | null, reason: string) {
  logWarn('camera.email_relay.refused', 'An e-mail from another app was refused', { caller: CALLER, template, reason });
}

async function deliver(template: string | null, email: SendEmailInput) {
  const result = await sendEmail(email);
  (result.sent ? logInfo : logWarn)(`camera.email_relay.${result.sent ? 'sent' : 'failed'}`, 'E-mail for another app', { caller: CALLER, template, ...(result.sent ? {} : { reason: result.error.startsWith('missing_') ? result.error : 'provider_rejected' }) });
  return apiSuccess(result.sent ? { sent: true, messageId: result.messageId } : { sent: false, error: template ? 'provider_rejected' : result.error });
}

export const POST = withErrorHandler(async (request: NextRequest) => {
  assertMessmassCapability(request, 'email');
  await checkRateLimit(request, RATE_LIMITS.INTERNAL_WRITE);

  const body = (await request.json().catch(() => null)) ?? {};
  const to = sanitizeEmail(String(body.to || ''));

  if (body.template === undefined) {
    if (!LEGACY_BODY_ACCEPTED) {
      refused(null, 'template_required');
      throw apiBadRequest('template_required');
    }
    logWarn('camera.email_relay.legacy_body', 'An e-mail without a template', { caller: CALLER });
    if (!to) throw apiBadRequest('to is required (must be a valid email address)');
    const subject = String(body.subject || '').trim().slice(0, 200);
    if (!subject) throw apiBadRequest('subject is required');
    const html = String(body.html || '');
    if (!html) throw apiBadRequest('html is required');
    return deliver(null, { to, subject, html, text: typeof body.text === 'string' ? body.text : undefined, from: buildFrom(body.fromName, body.fromLocalPart) });
  }

  const template = relayTemplate(String(body.template));
  if (!template) {
    refused(null, 'unknown_template');
    throw apiBadRequest('unknown_template');
  }
  if (!to) {
    refused(body.template, 'invalid_recipient');
    throw apiBadRequest('invalid_recipient');
  }
  if (!relayRecipientAllowed(template, to)) {
    refused(body.template, 'recipient_not_allowed');
    throw apiForbidden();
  }
  const email = template.render(body.data);
  if (!email) {
    refused(body.template, 'invalid_data');
    throw apiBadRequest('invalid_data');
  }
  return deliver(body.template, { to, ...email, from: buildFrom() });
});
