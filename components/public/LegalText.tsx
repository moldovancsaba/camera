/**
 * The simple formatting of a landing page's legal texts: headings, bold, lists and links. It builds React elements only, so HTML in the text is shown as typed and never
 * runs, and a link is a link only for http, https and mailto. Plain text keeps its own line breaks.
 */

import type { ReactNode } from 'react';
import { Anchor, Text, Title } from '@/components/gds/PublicPrimitives';

function safeHref(address: string): string | null {
  try {
    const url = new URL(address);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Bold and links inside one line or paragraph; anything that is not one of them stays as typed. */
function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(/\*\*(.+?)\*\*|\[([^\]\n]+)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/g)) {
    const [whole, bold, label, address] = match;
    const href = address ? safeHref(address) : null;
    if (bold === undefined && !href) continue;
    nodes.push(text.slice(last, match.index));
    nodes.push(
      bold !== undefined ? <strong key={match.index}>{inline(bold)}</strong> : (
        <Anchor key={match.index} href={href ?? undefined} target="_blank" rel="noopener noreferrer" inherit underline="always">{label}</Anchor>
      ),
    );
    last = match.index + whole.length;
  }
  nodes.push(text.slice(last));
  return nodes;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
const BULLET = /^\s*[-*+]\s+(.+)$/;
const NUMBERED = /^\s*(\d+)[.)]\s+(.+)$/;

export default function LegalText({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const start = i;
    const heading = HEADING.exec(lines[i]);
    if (!lines[i].trim()) {
      i += 1;
    } else if (heading) {
      // The page's own title is the h1.
      const level = Math.min(6, heading[1].length + 1) as 2 | 3 | 4 | 5 | 6;
      blocks.push(<Title key={start} order={level} size={level === 2 ? 'h3' : 'h4'} mt="lg" mb="xs">{inline(heading[2])}</Title>);
      i += 1;
    } else if (BULLET.test(lines[i]) || NUMBERED.test(lines[i])) {
      const pattern = BULLET.test(lines[i]) ? BULLET : NUMBERED;
      const items: ReactNode[] = [];
      const first = Number(NUMBERED.exec(lines[i])?.[1] ?? 1);
      for (; i < lines.length; i += 1) {
        const item = pattern.exec(lines[i]);
        if (!item) break;
        items.push(<li key={i}>{inline(item[item.length - 1])}</li>);
      }
      const style = { margin: '0 0 1rem', paddingInlineStart: '1.5rem' };
      blocks.push(
        pattern === BULLET
          ? <ul key={start} style={{ ...style, listStyle: 'disc' }}>{items}</ul>
          : <ol key={start} start={first} style={{ ...style, listStyle: 'decimal' }}>{items}</ol>,
      );
    } else {
      const paragraph: string[] = [];
      for (; i < lines.length && lines[i].trim() && !HEADING.test(lines[i]) && !BULLET.test(lines[i]) && !NUMBERED.test(lines[i]); i += 1) paragraph.push(lines[i]);
      blocks.push(<Text key={start} inherit mb="md" style={{ whiteSpace: 'pre-wrap' }}>{inline(paragraph.join('\n'))}</Text>);
    }
  }
  return <>{blocks}</>;
}
