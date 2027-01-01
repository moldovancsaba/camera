'use client';

/**
 * The browser's Back inside the user journey (finding U-08). The journey is one address, so Back used to leave it and lose the photo, the name and the consent. Every place the user reaches
 * gets one browser history entry; Back goes to the place before, and a journey that returns to an earlier place by itself (a retake, the next photo) takes its entries away again. The page
 * decides how a place is shown again, and may refuse (a photo is being sent).
 */

import { useCallback, useEffect, useRef } from 'react';

const DEPTH = 'captureDepth';

/** The places behind the user after reaching `place`: a place already behind them is a return to it, any other is one further. */
export function placesAfter(places: readonly string[], place: string): string[] {
  const at = places.indexOf(place);
  return at >= 0 ? places.slice(0, at + 1) : [...places, place];
}

const depthNow = (): number | null => {
  const depth = (window.history.state as Record<string, unknown> | null)?.[DEPTH];
  return typeof depth === 'number' ? depth : null;
};

/**
 * `place` is where the user is (null while nothing can be said, e.g. loading); `before` the places that lie before the first one (a return from a sign-in lands in the middle).
 * `goTo` shows an earlier place again and returns false to stay.
 */
export function useJourneyBack(place: string | null, before: readonly string[], goTo: (target: string) => boolean): void {
  const places = useRef<string[]>([]);
  const travelling = useRef(false);
  const latest = useRef({ before, goTo });
  useEffect(() => {
    latest.current = { before, goTo };
  });

  const travel = useCallback((by: number) => {
    travelling.current = true;
    window.history.go(by);
  }, []);

  /** Brings the browser's entries in step with the places. */
  const sync = useCallback(() => {
    if (travelling.current || places.current.length === 0) return;
    const wanted = places.current.length - 1;
    if (depthNow() === null) window.history.replaceState({ ...window.history.state, [DEPTH]: 0 }, '');
    const depth = depthNow() ?? 0;
    if (depth > wanted) travel(wanted - depth);
    else for (let next = depth + 1; next <= wanted; next += 1) window.history.pushState({ [DEPTH]: next }, '');
  }, [travel]);

  useEffect(() => {
    if (!place) return;
    places.current = places.current.length > 0 ? placesAfter(places.current, place) : placesAfter(latest.current.before, place);
    sync();
  }, [place, sync]);

  useEffect(() => {
    const onPop = () => {
      if (travelling.current) {
        travelling.current = false;
        sync();
        return;
      }
      const depth = depthNow();
      if (depth === null || places.current.length === 0) return;
      const here = places.current.length - 1;
      if (depth >= here) sync();
      else if (!latest.current.goTo(places.current[depth])) travel(here - depth);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [sync, travel]);
}
