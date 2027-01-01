'use client';

import { useEffect, useRef } from 'react';
import { InlineAlert } from '@sovereignsquad/gds-core/client';
import { fieldOfEventProblem, type EventFormField } from '@/lib/events/form-problem';

/** What is wrong with an event form. A new object for every attempt, so the same problem twice brings the person to the field twice. */
export interface EventProblem {
  message: string;
  field: EventFormField | null;
}

export const eventProblem = (message: string): EventProblem => ({ message, field: fieldOfEventProblem(message) });

/** The message beside the Save button. The field it is about carries `data-field` or its `name`; the page scrolls to it and puts the cursor there. */
export default function EventFormProblem({ problem }: { problem: EventProblem | null }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!problem) return;
    const form = place.current?.closest('form');
    const field = problem.field ? form?.querySelector<HTMLElement>(`[data-field="${problem.field}"], [name="${problem.field}"]`) : null;
    (field ?? place.current)?.scrollIntoView({ block: 'center' });
    (field?.matches('input, textarea') ? field : field?.querySelector<HTMLElement>('button, input'))?.focus({ preventScroll: true });
  }, [problem]);
  return <div ref={place}>{problem ? <InlineAlert title="Not saved" message={problem.message} severity="error" /> : null}</div>;
}
