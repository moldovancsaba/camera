/**
 * messmass -> camera provisioning. messmass is the source of truth for
 * organisations, partners and events; these helpers create/link the mirror
 * records in camera and stamp the messmass ids for a shared identity.
 *
 * Hybrid identity (per product decision): link an existing camera record by
 * messmass id, else by name (case-insensitive), else create a new one.
 *
 * Events reuse camera's inheritPartnerDefaults() so a provisioned event gets its
 * partner's default design (brand colors / frames / logos), still editable in
 * camera via the *Overridden flags.
 */
import { NOT_RESTORED, deletedCollection } from '@/lib/db/archive';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS, generateId, generateTimestamp } from '@/lib/db/schemas';
import { inheritPartnerDefaults } from '@/lib/db/events';
import { apiBadRequest, apiNotFound } from '@/lib/api';
import { logWarn } from '@/lib/observability/logger';
import { after } from 'next/server';
import { defaultPhotoVetting } from '@/lib/events/photo-vetting';
import { collectMessmassLogo, nextPartnerLogoUrl } from '@/lib/library/messmass-logo';
import { scheduleScreenForNewEvent } from '@/lib/screen/new-event-screen';

function ci(name: string) {
  return { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' };
}

export async function upsertOrganization(input: { messmassOrganizationId?: string; name: string }) {
  const db = await connectToDatabase();
  const name = String(input.name || '').trim();
  const now = generateTimestamp();
  let org = input.messmassOrganizationId
    ? await db.collection(COLLECTIONS.ORGANIZATIONS).findOne({ messmassOrganizationId: input.messmassOrganizationId })
    : null;
  if (!org && name) org = await db.collection(COLLECTIONS.ORGANIZATIONS).findOne({ name: ci(name) });
  if (org) {
    await db.collection(COLLECTIONS.ORGANIZATIONS).updateOne(
      { _id: org._id },
      { $set: { messmassOrganizationId: input.messmassOrganizationId || org.messmassOrganizationId, updatedAt: now } },
    );
    return { organizationId: org.organizationId, name: org.name, created: false, linked: true };
  }
  const doc = { organizationId: generateId(), name, messmassOrganizationId: input.messmassOrganizationId, source: 'messmass', createdAt: now, updatedAt: now };
  await db.collection(COLLECTIONS.ORGANIZATIONS).insertOne(doc);
  return { organizationId: doc.organizationId, name: doc.name, created: true, linked: false };
}

/**
 * The partner's logo from messmass is collected into its library and made its default (camera#412, owner answer 153: an automatic default is collected
 * automatically and made the default). Idempotent: a logo already imported is left as it is, so an editor's choice is never undone. Never throws.
 */
export async function collectPartnerLogo(partnerId: string): Promise<void> {
  try {
    const db = await connectToDatabase();
    const partner = await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId });
    if (!partner || !partner.logoUrl) return;
    await collectMessmassLogo(db, partner, { createdBy: 'messmass', now: generateTimestamp() });
  } catch (error) {
    console.warn('the logo from messmass could not be collected for a provisioned partner', error);
  }
}

/** After the response, so provisioning stays quick (the download is bounded to 8 seconds); a failure is logged and the import button on the partner page still works. */
function collectPartnerLogoLater(partnerId: string, logoUrl: string) {
  if (logoUrl) after(() => collectPartnerLogo(partnerId));
}

export async function upsertPartner(input: { messmassPartnerId?: string; name: string; logoUrl?: string; organizationId?: string }) {
  const db = await connectToDatabase();
  const name = String(input.name || '').trim();
  const now = generateTimestamp();
  let partner = input.messmassPartnerId
    ? await db.collection(COLLECTIONS.PARTNERS).findOne({ messmassPartnerId: input.messmassPartnerId })
    : null;
  if (!partner && name) {
    // A display-name match is safe only for an unlinked legacy partner. Two
    // Messmass partners may share a name; never steal a partner linked to a
    // different Messmass id.
    const nameQuery = ci(name);
    partner = await db.collection(COLLECTIONS.PARTNERS).findOne(input.messmassPartnerId
      ? {
          $and: [
            { name: nameQuery },
            { $or: [{ messmassPartnerId: { $exists: false } }, { messmassPartnerId: null }, { messmassPartnerId: '' }] },
          ],
        }
      : { name: nameQuery });
  }
  if (partner) {
    const set: Record<string, unknown> = { updatedAt: now };
    if (input.messmassPartnerId) set.messmassPartnerId = input.messmassPartnerId;
    if (input.organizationId) set.organizationId = input.organizationId;
    if (input.logoUrl) {
      // A new logo from messmass replaces the address camera took from it earlier, never one that was set by hand (camera#419).
      const imported = (await db.collection(COLLECTIONS.LOGOS).find({ scope: 'partner', partnerId: partner.partnerId, source: 'messmass' }).toArray()).map((doc) => String(doc.sourceUrl ?? ''));
      const next = nextPartnerLogoUrl(partner.logoUrl, input.logoUrl, imported);
      if (next) set.logoUrl = next;
    }
    await db.collection(COLLECTIONS.PARTNERS).updateOne({ _id: partner._id }, { $set: set });
    collectPartnerLogoLater(String(partner.partnerId), String(set.logoUrl || partner.logoUrl || ''));
    return { partnerId: partner.partnerId, name: partner.name, created: false, linked: true };
  }
  const doc: Record<string, unknown> = {
    partnerId: generateId(), name, isActive: true,
    // New Messmass partners inherit shared global assets; synchronization
    // never opts an already-linked legacy partner into the new contract.
    visualAssetPolicy: { inheritanceVersion: 2, hidden: [], blockedForChildren: [] },
    logoUrl: input.logoUrl || undefined, organizationId: input.organizationId,
    messmassPartnerId: input.messmassPartnerId, source: 'messmass', createdAt: now, updatedAt: now,
  };
  await db.collection(COLLECTIONS.PARTNERS).insertOne(doc);
  collectPartnerLogoLater(doc.partnerId as string, input.logoUrl || '');
  return { partnerId: doc.partnerId as string, name: doc.name as string, created: true, linked: false };
}

export async function findPartners(query: { name?: string; messmassPartnerId?: string; limit?: number }) {
  const db = await connectToDatabase();
  const q: Record<string, unknown> = {};
  if (query.messmassPartnerId) q.messmassPartnerId = query.messmassPartnerId;
  else if (query.name) q.name = ci(query.name);
  const docs = await db.collection(COLLECTIONS.PARTNERS).find(q).limit(Math.min(query.limit ?? 50, 200)).toArray();
  return docs.map((p) => ({ partnerId: p.partnerId, name: p.name, messmassPartnerId: p.messmassPartnerId ?? null, organizationId: p.organizationId ?? null }));
}

export async function provisionEvent(input: {
  messmassEventId: string;
  messmassPartnerId?: string;
  partnerId?: string;
  eventName: string;
  eventDate?: string | null;
  cameraEventId?: string;
  replaceMessmassEventId?: string;
}) {
  const db = await connectToDatabase();
  const now = generateTimestamp();
  if (!input.messmassEventId) {
    throw apiBadRequest('messmassEventId is required');
  }
  let partner = input.partnerId ? await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId: input.partnerId }) : null;
  if (!partner && input.messmassPartnerId) partner = await db.collection(COLLECTIONS.PARTNERS).findOne({ messmassPartnerId: input.messmassPartnerId });
  if (!partner) {
    throw apiNotFound('camera partner (provision the partner first)');
  }

  // Idempotent: exactly one Camera event per Messmass event. Existing mirrors
  // are refreshed from Messmass's canonical title, date, and partner mapping.
  const existing = await db.collection(COLLECTIONS.EVENTS).findOne({ messmassEventId: input.messmassEventId });
  if (existing && input.cameraEventId && existing.eventId !== input.cameraEventId) {
    throw apiBadRequest('Messmass event is already linked to a different Camera event');
  }
  if (!existing && !input.cameraEventId) {
    // Deleted here on purpose: it stays deleted until someone restores it, and never comes back as a second, empty event (camera#812)
    const deleted = await deletedCollection(db, COLLECTIONS.EVENTS).findOne({ messmassEventId: input.messmassEventId, ...NOT_RESTORED });
    if (deleted) {
      logWarn('events.provision_matched_deleted', 'messmass sent an event that was deleted in camera; it stays deleted', { eventId: String(deleted._id) });
      return { eventId: deleted.eventId as string, mongoId: String(deleted._id), partnerId: partner.partnerId, created: false };
    }
  }
  let target = existing;
  if (input.cameraEventId) {
    target = await db.collection(COLLECTIONS.EVENTS).findOne({ eventId: input.cameraEventId });
    if (!target) throw apiNotFound('camera event to link');
    if (target.partnerId !== partner.partnerId) {
      throw apiBadRequest('Camera event belongs to a different partner and cannot be linked to this Messmass event');
    }
    const currentMessmassEventId = String(target.messmassEventId || '');
    if (currentMessmassEventId && currentMessmassEventId !== input.messmassEventId && currentMessmassEventId !== input.replaceMessmassEventId) {
      throw apiBadRequest('Camera event is already linked to a different Messmass event');
    }
  }

  const eventName = typeof input.eventName === 'string' && input.eventName.length ? input.eventName : 'Untitled event';
  const canonicalFields: Record<string, unknown> = {
    messmassEventId: input.messmassEventId,
    name: eventName,
    partnerId: partner.partnerId,
    partnerName: partner.name,
    source: 'messmass',
    updatedAt: now,
  };
  if (input.eventDate !== null && input.eventDate !== undefined && input.eventDate !== '') {
    canonicalFields.eventDate = input.eventDate;
  }
  if (target) {
    const update: Record<string, unknown> = { $set: canonicalFields };
    if (input.eventDate === null || input.eventDate === undefined || input.eventDate === '') {
      update.$unset = { eventDate: '' };
    }
    // Recheck ownership in the write filter as well as above. A concurrent
    // link request must not let two Messmass events claim the same Camera event.
    const allowedCurrentLinks: Record<string, unknown>[] = [
      { messmassEventId: input.messmassEventId },
      { messmassEventId: { $exists: false } },
      { messmassEventId: null },
      { messmassEventId: '' },
    ];
    if (input.replaceMessmassEventId) {
      allowedCurrentLinks.push({ messmassEventId: input.replaceMessmassEventId });
    }
    const result = await db.collection(COLLECTIONS.EVENTS).updateOne(
      { _id: target._id, partnerId: partner.partnerId, $or: allowedCurrentLinks },
      update,
    );
    if (result.matchedCount !== 1) {
      throw apiBadRequest('Camera event link changed while it was being saved; refresh and retry the exact event link');
    }
    return { eventId: target.eventId, mongoId: String(target._id), partnerId: partner.partnerId, created: false };
  }

  const defaults = await inheritPartnerDefaults(partner.partnerId);
  const doc: Record<string, unknown> = {
    eventId: generateId(),
    name: eventName,
    partnerId: partner.partnerId,
    partnerName: partner.name,
    eventDate: input.eventDate || undefined,
    isActive: true,
    showLogo: false,
    ...((partner.visualAssetPolicy as { inheritanceVersion?: unknown } | undefined)?.inheritanceVersion === 2
      ? { visualAssetPolicy: { inheritanceVersion: 2, hidden: [] } }
      : {}),
    customPages: [],
    experienceTemplate: { mode: 'inherit' },
    journeyDefaults: true, // the journey defaults (default consent page and the like) apply to events created from now on (camera#330)
    submissionCount: 0,
    // partner default design (editable in camera)
    brandColor: defaults.brandColor,
    brandBorderColor: defaults.brandBorderColor,
    brandColorsOverridden: defaults.brandColorsOverridden,
    frames: defaults.frames,
    framesOverridden: defaults.framesOverridden,
    logos: defaults.logos || [],
    logosOverridden: defaults.logosOverridden,
    // On the slot model from the start (camera#419): the event looks at its partner for its logo and stores only what an editor sets.
    slots: {},
    // Photo vetting (camera#263): the default of the rollout.
    photoVetting: defaultPhotoVetting(),
    // Generated default frames are event-level opt-in; provisioning never renders one.
    generatedFrameEnabled: false,
    messmassEventId: input.messmassEventId,
    source: 'messmass',
    createdAt: now,
    updatedAt: now,
  };
  const res = await db.collection(COLLECTIONS.EVENTS).insertOne(doc);
  // Generated default frames are opt-in. The event editor takes the snapshot and draws the images only when a manager asks to generate one.
  scheduleScreenForNewEvent(res.insertedId);
  return { eventId: doc.eventId as string, mongoId: String(res.insertedId), partnerId: partner.partnerId, created: true };
}
