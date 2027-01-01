import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MantineProvider } from '@mantine/core';
import LegalText from './LegalText';

const html = (text: string) => renderToStaticMarkup(<MantineProvider><LegalText text={text} /></MantineProvider>);

test('headings, bold, lists and links are drawn, and plain text keeps its line breaks', () => {
  const out = html('# Privacy\nFirst line\nSecond line\n\n- one\n- **two**\n\n3. three\n4. four\n\n[Site](https://example.com/a_(b)) [Mail](mailto:a@example.com)');
  assert.match(out, /<h2[^>]*>Privacy<\/h2>/);
  assert.match(out, /First line\nSecond line/);
  assert.match(out, /<ul[^>]*><li>one<\/li><li><strong>two<\/strong><\/li><\/ul>/);
  assert.match(out, /<ol start="3"[^>]*><li>three<\/li><li>four<\/li><\/ol>/);
  assert.match(out, /href="https:\/\/example\.com\/a_\(b\)"/);
  assert.match(out, /href="mailto:a@example\.com"/);
});

test('HTML is shown as typed and only http, https and mailto become links', () => {
  const out = html('<img src=x onerror=alert(1)> [a](javascript:alert(1)) [b](data:text/html,x) [c](/local)');
  assert.equal(/<img|<a /.test(out), false, out);
  assert.match(out, /&lt;img src=x/);
  assert.match(out, /\[a\]\(javascript:/);
});
