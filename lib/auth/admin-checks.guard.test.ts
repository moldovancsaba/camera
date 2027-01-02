import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// The rule "is this a global admin" lives in isGlobalAdminSession (lib/partners/authorization.ts). A comparison written again elsewhere can forget
// the access half of it. Allowed: the rule itself, requireAdmin (it has a sentence of its own for each half), and the development sign-in, which builds a session from a chosen role.
const ALLOWED = new Set(['lib/partners/authorization.ts', 'lib/api/middleware.ts', 'app/api/auth/dev-login/route.ts']);

test('no file compares the app role with an admin role itself', () => {
  const files = ['app', 'lib'].flatMap((root) => readdirSync(root, { recursive: true, encoding: 'utf8' }).map((file) => `${root}/${file}`));
  const offenders = files
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !ALLOWED.has(file))
    .filter((file) => /appRole\s*[!=]==?\s*['"](?:super)?admin['"]/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(offenders, [], 'call isGlobalAdminSession instead');
});
