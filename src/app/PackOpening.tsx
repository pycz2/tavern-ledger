// The pack on the corner of the right page. It opens when a calculation starts, and whenever the player taps it.

import { useSignal, useSignalEffect } from '@preact/signals';
import { useEffect } from 'preact/hooks';

import cardBack from '../assets/card-back.webp';
import wrapper from '../assets/pack.webp';
import { t } from '../i18n/index.ts';
import { settings, stale } from './state/settings.ts';
import { classes } from './ui/root.ts';

const CARDS = 5;

export function PackOpening() {
  const isOpening = useSignal(false);
  useSignalEffect(() => {
    // Without `peek` the end of one opening would start the next. Before `start` there is nothing to calculate.
    if (settings.value !== null && stale.value && !isOpening.peek()) isOpening.value = true;
  });
  const isStill = useReducedMotion();
  const pack = (
    <>
      {Array.from({ length: CARDS }, (_, i) => (
        <img key={i} class="pack-card" src={cardBack} width="320" height="448" alt="" />
      ))}
      <span class="pack-body"><img src={wrapper} width="480" height="720" alt="" /></span>
      <img class="pack-strip" src={wrapper} width="480" height="720" alt="" />
    </>
  );
  if (isStill) return <div class="pack pack-open">{pack}</div>;
  return (
    <button
      type="button" class={classes('pack', isOpening.value && 'pack-opening')} aria-label={t.value.openPack}
      onClick={() => { isOpening.value = true; }}
      // All parts move for the same time, so the first end is the end of everything.
      onAnimationEnd={() => { isOpening.value = false; }}
    >
      {pack}
    </button>
  );
}

function useReducedMotion(): boolean {
  const query = matchMedia('(prefers-reduced-motion: reduce)');
  const isReduced = useSignal(query.matches);
  useEffect(() => {
    const follow = () => { isReduced.value = query.matches; };
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, []);
  return isReduced.value;
}
