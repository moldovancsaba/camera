import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MantineProvider } from '@mantine/core';
import { renderToStaticMarkup } from 'react-dom/server';
import UiLanguageProvider from '@/components/i18n/UiLanguageProvider';
import AcceptPage from './AcceptPage';

const noop = () => undefined;
const render = (config: Parameters<typeof AcceptPage>[0]['config']) =>
  renderToStaticMarkup(
    <MantineProvider>
      <AcceptPage config={config} pageId="p1" onNext={noop} />
    </MantineProvider>,
  );
const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;

test('a consent page with a list shows one checkbox per item, each with its link opening in a new tab, and the button is there to say what is missing', () => {
  const html = render({
    title: 'Before we start',
    description: 'Please accept all.',
    checkboxText: '',
    buttonText: 'Continue',
    checkboxes: [
      { text: 'I accept the Terms and conditions', linkUrl: 'https://seyuselfies.com/en/legal/terms' },
      { text: 'I accept cookies', linkUrl: 'https://seyuselfies.com/en/legal/cookies' },
      { text: 'I have read the Privacy policy', linkUrl: 'https://seyuselfies.com/en/policies' },
    ],
  });
  assert.equal(count(html, /type="checkbox"/g), 3);
  assert.equal(count(html, /target="_blank"/g), 3);
  assert.equal(count(html, /rel="noopener noreferrer"/g), 3);
  for (const href of ['https://seyuselfies.com/en/legal/terms', 'https://seyuselfies.com/en/legal/cookies', 'https://seyuselfies.com/en/policies']) assert.ok(html.includes(`href="${href}"`), href);
  for (const text of ['I accept the Terms and conditions', 'I accept cookies', 'I have read the Privacy policy']) assert.ok(html.includes(text), text);
  assert.ok(!/<button[^>]*disabled/.test(html), 'a press without the ticks explains what is missing (finding U-15); the page still does not go on');
});

test('a page with only the older single checkbox text still shows one checkbox and no link', () => {
  const html = render({ title: 'Terms', description: '', checkboxText: 'I have read and agree to the terms above.', buttonText: 'Next' });
  assert.equal(count(html, /type="checkbox"/g), 1);
  assert.equal(count(html, /target="_blank"/g), 0);
  assert.ok(html.includes('I have read and agree to the terms above.'));
});

test('a checkbox without a link has no link, and a page with a list ignores the older single text', () => {
  const html = render({ title: 'T', description: '', checkboxText: 'old text', buttonText: 'Go', checkboxes: [{ text: 'Only this one' }] });
  assert.equal(count(html, /type="checkbox"/g), 1);
  assert.equal(count(html, /target="_blank"/g), 0);
  assert.ok(html.includes('Only this one'));
  assert.equal(html.includes('old text'), false);
});

// Shown and required on every checkbox (issue 558, owner answer 297).
const BASE = { title: 'T', description: '', checkboxText: '', buttonText: 'Continue' };

test('a checkbox that is switched off is not drawn, and the ones that are on are', () => {
  const html = render({ ...BASE, checkboxes: [{ text: 'Shown one' }, { text: 'Hidden one', shown: false }, { text: 'Shown two', linkUrl: 'https://example.com/two' }] });
  assert.equal(count(html, /type="checkbox"/g), 2);
  assert.ok(html.includes('Shown one') && html.includes('Shown two'));
  assert.equal(html.includes('Hidden one'), false);
  assert.equal(count(html, /target="_blank"/g), 1);
});

test('an optional checkbox is marked "(optional)", a required one is not', () => {
  const mixed = render({ ...BASE, checkboxes: [{ text: 'Terms', required: true }, { text: 'News', required: false }, { text: 'Plain' }] });
  assert.equal(count(mixed, /\(optional\)/g), 1);
  const allOptional = render({ ...BASE, checkboxes: [{ text: 'News', required: false }, { text: 'Offers', required: false }] });
  assert.equal(count(allOptional, /\(optional\)/g), 2);
});

test('the markers are the Dictionary text, in the language of the event', () => {
  const html = renderToStaticMarkup(
    <MantineProvider>
      <UiLanguageProvider language="hu">
        <AcceptPage config={{ ...BASE, checkboxes: [{ text: 'Hírlevél', required: false }] }} pageId="p1" onNext={noop} />
      </UiLanguageProvider>
    </MantineProvider>,
  );
  assert.ok(html.includes('(nem kötelező)'));
});

test('a web address typed in the text is a link, without the full stop behind it, and the text stays as the editor wrote it (finding U-14)', () => {
  const html = render({ title: 'T', description: '', checkboxText: 'Accetto i termini: https://www.example.com/privacy.', buttonText: 'Go' });
  assert.ok(html.includes('href="https://www.example.com/privacy"'));
  assert.ok(html.replace(/<[^>]+>/g, '').includes('Accetto i termini: https://www.example.com/privacy.'));
});

test('what the user ticked before is still ticked when they come back to the page', () => {
  const html = renderToStaticMarkup(
    <MantineProvider>
      <AcceptPage config={{ ...BASE, checkboxes: [{ text: 'One' }, { text: 'Two' }] }} pageId="p1" initialChecked={[true, false]} onNext={noop} />
    </MantineProvider>,
  );
  assert.equal(count(html, /<input[^>]*checked=""/g), 1);
});
