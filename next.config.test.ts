// WHAT: Pins next.config.ts images.remotePatterns to camera's own image hosts,
//   using Next's real matcher (the one /_next/image applies to ?url=).
// WHY: SEC-05 -- a wildcard Blob hostname or an open upload site in this list
//   turns camera's domain into a free image proxy for third-party content.
//   These tests fail if a wildcard or an unmeasured host creeps back in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasRemoteMatch } from 'next/dist/shared/lib/match-remote-pattern';
import type { RemotePattern } from 'next/dist/shared/lib/image-config';
import nextConfig from './next.config';
import { detectImageProvider, isLogoStorageHostname, LOGO_STORAGE_HOST } from './lib/imgbb/url';

const CAMERA_BLOB_HOST = 'bidx0njghn1voknt.public.blob.vercel-storage.com';
const OTHER_R2_ADDRESS = `pub-${'0'.repeat(32)}.r2.dev`; // another bucket's address, assembled so the fleet inventory does not list it as a host

// URLs are assembled from host strings on purpose: a literal scheme://host in
// a test would be picked up by scripts/fleet-audit-inventory.py as a phantom
// outbound host.
function u(host: string, path = '/x.jpg', scheme: 'https' | 'http' = 'https'): string {
  return `${scheme}://${host}${path}`;
}

function patterns(): RemotePattern[] {
  const list = nextConfig.images?.remotePatterns ?? [];
  return list.map((p) => (p instanceof URL ? { protocol: p.protocol.replace(/:$/, '') as RemotePattern['protocol'], hostname: p.hostname } : p));
}

function allowed(url: string): boolean {
  return hasRemoteMatch([], patterns(), new URL(url));
}

test('remotePatterns lists only Camera Blob and the public logo bucket, never ImgBB', () => {
  const list = patterns();
  assert.deepEqual(list.map((p) => p.hostname).sort(), [CAMERA_BLOB_HOST, LOGO_STORAGE_HOST].sort());
  for (const p of list) {
    assert.equal(p.protocol, 'https', `${p.hostname} must be https-only`);
    assert.equal(p.hostname.includes('*'), false, `${p.hostname} must not be a wildcard`);
  }
  assert.deepEqual(nextConfig.images?.domains ?? [], [], 'legacy images.domains must stay unset');
});

test('stored image URLs on the measured hosts are allowed', () => {
  assert.equal(allowed(u(CAMERA_BLOB_HOST, '/tryon-result-abc123.jpg')), true);
  assert.equal(allowed(u(CAMERA_BLOB_HOST, '/submissions/2026/final.png')), true);
  assert.equal(allowed(u(LOGO_STORAGE_HOST, '/logos/0a1b2c.png')), true);
  assert.equal(allowed(u('i.ibb.co', '/AbC123x/photo.jpg')), false, 'ImgBB remains a backup host, not a browser image source');
});

test('other Blob stores, imgbb viewer/site hosts, http and lookalikes are refused', () => {
  const refused = [
    u('someoneelse0123456.public.blob.vercel-storage.com'),
    u('imgbb.com'),
    u('ibb.co', '/AbC123x'),
    u('i.ibb.co', '/AbC123x/photo.jpg', 'http'),
    u(CAMERA_BLOB_HOST, '/x.jpg', 'http'),
    u('i.ibb.co.attacker.invalid'),
    u(`${CAMERA_BLOB_HOST}.attacker.invalid`),
    u('attacker.invalid', '/a.avif'),
    u(LOGO_STORAGE_HOST, '/logos/a.png', 'http'),
    u(LOGO_STORAGE_HOST, '/assets/someone-elses-file.png'),
    u(`${LOGO_STORAGE_HOST}.attacker.invalid`, '/logos/a.png'),
    u(OTHER_R2_ADDRESS, '/logos/a.png'),
  ];
  for (const url of refused) {
    assert.equal(allowed(url), false, `${url} must not be optimizable`);
  }
});

test('Content Security Policy blocks ImgBB image and API requests from browser code', async () => {
  const headers = await nextConfig.headers?.();
  const policy = headers?.flatMap((rule) => rule.headers).find((header) => header.key === 'Content-Security-Policy')?.value ?? '';
  assert.match(policy, /img-src [^;]+/);
  assert.doesNotMatch(policy, /i\.ibb\.co|imgbb\.com/i);
});

test('every allowed host is one the app itself classifies as an image provider', () => {
  for (const p of patterns()) {
    assert.ok(detectImageProvider(u(p.hostname, '/token/name.jpg')) !== null || isLogoStorageHostname(p.hostname), p.hostname);
  }
});

test('the old address of the vetting page (the try-on page that also held the photo vetting) still leads to the vetting page', async () => {
  const redirects = (await nextConfig.redirects?.()) ?? [];
  const to = (source: string) => redirects.find((redirect) => redirect.source === source)?.destination;
  assert.equal(to('/admin/tryon/vetting'), '/admin/vetting');
  assert.equal(to('/admin/tryon-results'), '/admin/vetting');
  assert.equal(to('/admin/tryon/analytics'), '/admin/analytics', 'the all-events analytics page was at the address of the try-on report');
  assert.ok(redirects.every((redirect) => redirect.permanent === false), 'a redirect that may be taken away again is not permanent');
});

test('the legacy event-less /capture page redirects to the home page, not permanently (P0-29)', async () => {
  const redirects = (await nextConfig.redirects?.()) ?? [];
  assert.ok(redirects.some((r) => r.source === '/capture' && r.destination === '/' && r.permanent === false));
  assert.equal(redirects.some((r) => r.source.startsWith('/capture/')), false, 'the event journey is not redirected');
});
