import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import { COMPUTABLE_COUNTERS, COUNTER_FAMILIES } from '@/lib/analytics/counters';
import { cameraAdminVocabularyPacks } from '@/lib/gds/camera-admin-vocabulary';
import { adminMessageText } from './admin-errors';
import { adminPageText } from './admin-pages';

/** The event overview with its parts, and the Journey and Messmass tabs of Analytics (review finding P-15): every text on them has to have a Hungarian one. */
const SCREENS = [
  'app/admin/events/[id]/page.tsx',
  ...['DeleteEventButton', 'SlideshowManager', 'SlideshowLayoutManager', 'LandingPageManager', 'ShortLinksPanel', 'WelcomeScreenCard', 'DefaultStageCard', 'TaggedSlotPanel', 'kit/SlotPanel', 'library/LibraryUploadForm', 'library/LibraryUploadActiveToggle', 'library/ShareToChildrenToggle', 'analytics/JourneySection', 'analytics/JourneySwitch', 'analytics/MessmassSection', 'analytics/CountersSwitch'].map((name) => `components/admin/${name}.tsx`),
  'components/admin/library/tagged-kinds.ts',
  'lib/analytics/journey.ts',
];
const SHOWN = new Set(['title', 'description', 'label', 'caption', 'header', 'empty', 'message', 'alt', 'aria-label', 'actionLabel', 'noun', 'plural', 'parentName', 'partner', 'event', 'placeholder']);
/** Names and words that are the same in Hungarian. */
const SAME = new Set(['Partner', 'Android', 'Facebook', 'Google', 'Link', 'LinkedIn', 'WhatsApp', 'X (Twitter)', 'Messmass', 'logo', '', 'neutral', 'info', 'success', 'warning']);

/** The texts of a file that reach the page: what is given to `t`, what is given to a property that is shown, and the message of a button's action. Also gives the plain text between tags, which nothing translates. */
function textsOf(file: string): { texts: Set<string>; plain: string[] } {
  const texts = new Set<string>();
  const plain: string[] = [];
  const messages = new Map(cameraAdminVocabularyPacks.flatMap((pack) => Object.entries(pack.actions as Record<string, { defaultMessage: string }>).map(([id, action]) => [id, action.defaultMessage] as const)));
  /** The strings an expression can be: through a choice, `||` and `as const`, not into the values of a call. */
  const strings = (node: ts.Node | undefined): void => {
    if (!node) return;
    if (ts.isStringLiteralLike(node)) texts.add(node.text);
    else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(strings);
    else if (ts.isBinaryExpression(node)) strings(node.right);
    else if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) strings(node.expression);
    else if (ts.isElementAccessExpression(node) && ts.isParenthesizedExpression(node.expression)) strings(node.expression);
    else if (ts.isObjectLiteralExpression(node)) node.properties.forEach((property) => ts.isPropertyAssignment(property) && strings(property.initializer));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ['t', 'adminOperationText'].includes(node.expression.text)) strings(node.arguments[0]);
    if ((ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) && SHOWN.has(node.name.getText().replaceAll("'", ''))) strings(node.initializer);
    if (ts.isVariableDeclaration(node) && /LABELS?$/i.test(node.name.getText())) strings(node.initializer);
    if (ts.isJsxAttribute(node) && node.name.getText() === 'action') {
      // Also an action that is chosen: `uploading ? 'slot:upload-close' : 'slot:upload-open'`.
      const find = (part: ts.Node): void => {
        const message = ts.isStringLiteral(part) ? messages.get(part.text) : undefined;
        if (message) texts.add(message);
        part.forEachChild(find);
      };
      find(node);
    }
    if (ts.isJsxText(node) && /[A-Za-z]{2}/.test(node.text) && !(ts.isJsxElement(node.parent) && node.parent.openingElement.tagName.getText() === 'SemanticButton')) plain.push(node.text.trim());
    node.forEachChild(visit);
  };
  visit(ts.createSourceFile(file, readFileSync(path.join(process.cwd(), file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return { texts, plain };
}

const missing = (texts: Iterable<string>) => [...new Set(texts)].filter((text) => !SAME.has(text) && adminMessageText(text, 'hu') === text);

test('every text of the event overview and of the Journey and Messmass tabs has a Hungarian one', () => {
  const found = SCREENS.map((file) => ({ file, ...textsOf(file) }));
  assert.ok(found.flatMap((screen) => [...screen.texts]).length > 300, 'the scan found the texts');
  assert.deepEqual(missing(found.flatMap((screen) => [...screen.texts])), []);
  // The Analytics view reads `adminPageText`, which does not know the texts of admin-operations.ts.
  const analytics = found.filter((screen) => screen.file.includes('analytics/')).flatMap((screen) => [...screen.texts]);
  assert.deepEqual([...new Set(analytics)].filter((text) => !SAME.has(text) && adminPageText(text, 'hu') === text), []);
  assert.deepEqual(found.flatMap((screen) => screen.plain).filter((text) => !['/landing/', '/capture/'].includes(text)), [], 'text between tags goes through t()');
  assert.deepEqual(missing([...COMPUTABLE_COUNTERS, ...COUNTER_FAMILIES].map((counter) => counter.definition)), []);
  assert.deepEqual(missing(['Google', 'Facebook'].flatMap((name) => ['completed', 'cancelled', 'provider error', 'callback error', 'session expired'].map((outcome) => `${name} ${outcome}`))), []);
  assert.deepEqual(missing(['Cancel', 'Confirm', 'Delete', 'Reset']), [], 'the buttons of the question windows');
});

test('an error the server sends is shown in Hungarian when we know it, and as it is when we do not; English never changes', () => {
  assert.equal(adminMessageText('Forbidden', 'hu'), 'Ehhez nincs jogosultságod.');
  assert.equal(adminMessageText('Request failed (500)', 'hu'), 'A kérés nem sikerült (500).');
  assert.equal(adminMessageText('Partner-level Events manager access is required', 'hu'), 'Ehhez nincs jogosultságod.');
  assert.equal(adminMessageText('Image must be under 4 MB', 'hu'), 'A fájl legfeljebb 4 MB lehet.');
  assert.equal(adminMessageText('Landing page not found', 'hu'), 'Nem található.');
  assert.equal(adminMessageText('E11000 duplicate key', 'hu'), 'E11000 duplicate key');
  for (const language of ['en', 'de', '']) assert.equal(adminMessageText('Request failed (500)', language), 'Request failed (500)');
});
