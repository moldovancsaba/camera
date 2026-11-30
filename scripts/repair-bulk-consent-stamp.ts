/**
 * Repair the bulk consent stamp of 2026-11-21 (rules and reasons: lib/privacy/bulk-consent-stamp-repair.ts).
 *
 * Dry run (default, writes nothing):
 *   npx tsx scripts/repair-bulk-consent-stamp.ts
 * Apply (owner only; backs up every document it will change first, to a local JSON file and a `<collection>_backup_<UTC>` collection):
 *   npx tsx scripts/repair-bulk-consent-stamp.ts --apply --backup-dir <dir> --unknown=pending|skip
 * `--unknown` is required when the dry run reports an "unknown" group: nothing proves those guests consented, so the owner decides whether
 * Camera's cleanup gets them (pending) or they stay as they are (skip).
 * The dry run prints counts and document ids only, never a name, e-mail or address.
 */

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Document } from 'mongodb';
import { loadEnvFromFiles } from './load-env-from-files';
import { COLLECTIONS } from '@/lib/db/schemas';
import { closeConnection, connectToDatabase } from '@/lib/db/mongodb';
import { getDefaultsRollout } from '@/lib/admin/defaults-rollout';
import { hasVerifiedConsentAudit, type ConsentEventCache } from '@/lib/events/consent-audit-verification';
import {
  IMAGE_REPAIR_UPDATE,
  STAMP_FILTER,
  classifyStampedSubmission,
  submissionRepairUpdate,
  type RepairGroup,
  type UnknownMode,
} from '@/lib/privacy/bulk-consent-stamp-repair';

function parseArgs() {
  const argv = process.argv.slice(2);
  const value = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : undefined);
  const unknown = value('unknown');
  if (unknown !== undefined && unknown !== 'pending' && unknown !== 'skip') throw new Error('--unknown must be pending or skip');
  return { apply: argv.includes('--apply'), backupDir: value('backup-dir'), unknown: unknown as UnknownMode | undefined };
}

async function main() {
  const { apply, backupDir, unknown } = parseArgs();
  if (apply && !backupDir) throw new Error('--apply needs --backup-dir <dir>');
  loadEnvFromFiles();
  const db = await connectToDatabase();
  const submissions = db.collection(COLLECTIONS.SUBMISSIONS);
  const images = db.collection(COLLECTIONS.IMAGES);
  const rollout = await getDefaultsRollout(db);
  const eventCache: ConsentEventCache = new Map();
  const now = new Date();

  const stamped = await submissions.find(STAMP_FILTER).toArray();
  const plan: { doc: Document; group: RepairGroup }[] = [];
  for (const doc of stamped) {
    plan.push({ doc, group: classifyStampedSubmission(doc, await hasVerifiedConsentAudit(db, doc, rollout, eventCache)) });
  }
  const stampedImages = await images.countDocuments(STAMP_FILTER);

  const groups: Record<RepairGroup, Document[]> = { expired: [], pending: [], received: [], unknown: [] };
  for (const { doc, group } of plan) groups[group].push(doc);
  const exposed = (docs: Document[]) => docs.filter((d) => d.isShareVisible === true || d.isSlideshowEligible === true).length;
  const count = (docs: Document[], field: string) => docs.filter((d) => d[field] !== undefined).length;

  console.log(`Stamped submissions: ${stamped.length}; stamped images: ${stampedImages}`);
  console.log('group      count  share/slideshow-eligible now  gdprConsent  rightsGranted');
  for (const g of Object.keys(groups) as RepairGroup[]) {
    const docs = groups[g];
    console.log(`${g.padEnd(9)} ${String(docs.length).padStart(6)}  ${String(exposed(docs)).padStart(28)}  ${String(count(docs, 'gdprConsent')).padStart(11)}  ${String(count(docs, 'rightsGranted')).padStart(13)}`);
    console.log(`  sample ids: ${docs.slice(0, 5).map((d) => String(d._id)).join(', ') || '-'}`);
  }
  console.log('Fields gdprConsent and rightsGranted are not Camera fields either; their origin is unknown, so this script reports them and leaves them alone.');

  if (!apply) {
    console.log('\nDRY RUN: nothing was written. Re-run with --apply --backup-dir <dir>' + (groups.unknown.length ? ' --unknown=pending|skip' : '') + ' to repair.');
    return;
  }
  if (groups.unknown.length && !unknown) throw new Error(`${groups.unknown.length} submissions have no proof of consent: choose --unknown=pending or --unknown=skip`);

  // Backup first (local JSON, owner-only permissions, plus a backup collection), as the fleet data-safety rule requires.
  const stampUtc = now.toISOString().replace(/[-:]/g, '').slice(0, 13) + 'Z';
  mkdirSync(backupDir!, { recursive: true, mode: 0o700 });
  const imageDocs = await images.find(STAMP_FILTER).toArray();
  for (const [name, docs] of [[COLLECTIONS.SUBMISSIONS, stamped], [COLLECTIONS.IMAGES, imageDocs]] as const) {
    if (!docs.length) continue;
    const file = path.join(backupDir!, `${name}_bulk_consent_stamp_${stampUtc}.json`);
    writeFileSync(file, JSON.stringify(docs), { mode: 0o600 });
    chmodSync(file, 0o600);
    const backup = db.collection(`${name}_backup_${stampUtc}`);
    await backup.insertMany(docs);
    if ((await backup.countDocuments()) !== docs.length) throw new Error(`backup of ${name} is incomplete; nothing was changed`);
    console.log(`Backed up ${docs.length} ${name} to ${file} and ${name}_backup_${stampUtc}`);
  }

  let changed = 0;
  let skipped = 0;
  for (const { doc, group } of plan) {
    const update = submissionRepairUpdate(group, unknown ?? 'skip', now);
    if (!update) { skipped += 1; continue; }
    // The stamp filter makes every write conditional: a document someone changed since the dry run is left alone.
    const res = await submissions.updateOne({ _id: doc._id, ...STAMP_FILTER }, update);
    changed += res.modifiedCount;
  }
  const imagesChanged = (await images.updateMany(STAMP_FILTER, IMAGE_REPAIR_UPDATE)).modifiedCount;
  const left = await submissions.countDocuments(STAMP_FILTER);
  console.log(`Repaired ${changed} submissions (${skipped} skipped by choice), ${imagesChanged} images. Still stamped: ${left} (expected ${skipped}).`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeConnection());
