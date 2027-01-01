import { Fragment } from 'react';
import { Anchor } from '@mantine/core';

/** A typed web address, without the punctuation that ends its sentence. */
const ADDRESS = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/g;

/** A text with its typed web addresses as links that open in a new tab, so the user does not lose the journey (finding U-14). The text itself is unchanged. */
export default function LinkedText({ text }: { text: string }) {
  return (
    <>
      {text.split(ADDRESS).map((part, index) =>
        index % 2 === 1 ? (
          <Anchor key={index} href={part} target="_blank" rel="noopener noreferrer" inherit td="underline" onClick={(event) => event.stopPropagation()}>
            {part}
          </Anchor>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}
