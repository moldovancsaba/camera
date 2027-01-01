import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MantineProvider } from '@mantine/core';
import { renderToStaticMarkup } from 'react-dom/server';
import UiLanguageProvider from '@/components/i18n/UiLanguageProvider';
import { acceptanceSentence } from '@/lib/events/acceptance';
import { defaultConsentCheckboxes } from '@/lib/events/default-pages';
import WhoAreYouPage from './WhoAreYouPage';

const noop = () => undefined;
const config = { title: 'Ki vagy te?', description: 'Jelentkezz be.', nameLabel: 'A neved', emailLabel: 'Az e-mail-címed', buttonText: 'Tovább', enableSSOLogin: true, enablePseudoReg: true };
const render = (acceptance?: Parameters<typeof WhoAreYouPage>[0]['acceptance'], capturePhase?: 'onboarding' | 'presubmit', marketingOptIn?: Parameters<typeof WhoAreYouPage>[0]['marketingOptIn']) =>
  renderToStaticMarkup(
    <MantineProvider>
      <UiLanguageProvider language="hu">
        <WhoAreYouPage config={config} acceptance={acceptance} marketingOptIn={marketingOptIn} onNext={noop} eventId="e1" pageIndex={0} capturePhase={capturePhase} />
      </UiLanguageProvider>
    </MantineProvider>,
  );
const sentence = acceptanceSentence(defaultConsentCheckboxes('hu'), 'hu');

test('without the acceptance the page is as it was: sign-in links, enabled fields, no checkbox', () => {
  const html = render();
  assert.ok(!html.includes('data-acceptance'));
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 0);
  assert.ok(html.includes('href="/api/auth/login'), 'the sign-in buttons are links');
  assert.ok(!/<input[^>]*disabled/.test(html), 'the fields are on');
});

test('social sign-in after photo uses same-tab SSO and preserves the post-capture return phase', () => {
  const html = render(undefined, 'presubmit');
  assert.equal((html.match(/target="_blank"/g) ?? []).length, 0);
  assert.match(html, /captureEvent=e1/);
  assert.match(html, /capturePhase=presubmit/);
  assert.equal((html.match(/data-brand-signin=/g) ?? []).length, 2);
});

test('with the acceptance it is the client\'s sentence in one checkbox above the sign-in, and there is no sign-in address until it is ticked', () => {
  const html = render({ sentence, checked: false, onChange: noop });
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 1, 'one checkbox, not three');
  const plain = html.replace(/<[^>]+>/g, '');
  assert.ok(plain.includes('Elfogadom az Általános Szerződési Feltételeket, tudomásul veszem az Adatkezelési tájékoztatót és a Sütikezelési tájékoztatót'));
  for (const href of ['https://seyuselfies.com/hu/legal/terms', 'https://seyuselfies.com/hu/policies', 'https://seyuselfies.com/hu/legal/cookies']) assert.ok(html.includes(`href="${href}"`), href);
  assert.equal((html.match(/target="_blank"/g) ?? []).length, 3, 'each document opens in a new tab');
  assert.ok(html.indexOf('data-acceptance') < html.indexOf('data-brand-signin'), 'it sits under the intro text, above the sign-in buttons');
  assert.ok(!html.includes('href="/api/auth/login'), 'no sign-in address to follow while it is not ticked');
  assert.equal((html.match(/aria-disabled="true"/g) ?? []).length, 2, 'both sign-in buttons say they are off');
  assert.ok(html.includes('data-login-locked'), 'a touch on them explains what is missing (finding U-15)');
  assert.ok(!/<input[^>]*disabled/.test(html) && !/<button[^>]*disabled/.test(html), 'the fields and the continue button can be pressed; a press without the tick explains and does not go on');
});

test('ticked already (the user came back to the page): the page is on, the sign-in buttons are links again', () => {
  const html = render({ sentence, checked: true, onChange: noop });
  assert.ok(html.includes('href="/api/auth/login'));
  assert.ok(!html.includes('aria-disabled="true"'));
  assert.ok(!/<button[^>]*disabled/.test(html));
});

test('an acceptance the event made optional (issue 558) is marked, and the page works without the tick: links, fields and the continue button are on', () => {
  const html = render({ sentence, checked: false, required: false, onChange: noop });
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 1, 'the checkbox is still there');
  assert.ok(html.includes('(nem kötelező)'));
  assert.ok(html.includes('href="/api/auth/login'), 'the sign-in buttons are links');
  assert.ok(!html.includes('aria-disabled="true"'));
  assert.ok(!/<input[^>]*disabled/.test(html) && !/<button[^>]*disabled/.test(html));
  assert.ok(!/aria-required/.test(html), 'it says it is not required');
  assert.match(render({ sentence, checked: false, onChange: noop }), /aria-required/, 'a required one still says so');
});

test('marketing opt-in is a separate optional checkbox below legal acceptance and never locks login', () => {
  const marketing = { text: 'Nyitott vagyok klub és szurkolói fotó marketing kommunikációra.', checked: false, onChange: noop };
  const html = render({ sentence, checked: true, onChange: noop }, undefined, marketing);
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 2);
  assert.ok(html.indexOf('data-acceptance') < html.indexOf('data-marketing-opt-in'));
  assert.ok(html.indexOf('data-marketing-opt-in') < html.indexOf('data-brand-signin'));
  assert.match(html, /Nyitott vagyok klub és szurkolói fotó marketing kommunikációra\./);
  assert.equal((html.match(/aria-required/g) ?? []).length, 1, 'only the legal acceptance is mandatory');
  assert.ok(!html.includes('aria-disabled="true"'), 'leaving marketing unticked does not block sign-in');
});
