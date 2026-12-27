// The right page: the numbers, the probability and the price. Everything old stays, but pale, until something new comes.

import { useComputed } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

import { listOf, sentences, t } from '../i18n/index.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import { Answer } from './Answer.tsx';
import { Distribution } from './Distribution.tsx';
import { HelperSection } from './helper/HelperSection.tsx';
import { Failure } from './Note.tsx';
import { areNumbersInSight } from './NumbersBar.tsx';
import { Prices } from './Prices.tsx';
import { answeredSides, sidesOf } from './sides.ts';
import { calculatedSettings, calculation, confidence, retry, stale } from './state/settings.ts';
import { EmptyGoal } from './Trouble.tsx';

export function Result({ data }: { data: Data }) {
  const { emptyGoal } = calculation.value;
  return (
    <div class="result" aria-busy={stale.value}>
      {emptyGoal ? <EmptyGoal data={data} /> : <Answers data={data} />}
      <Progress data={data} />
      <HelperSection data={data} />
      <Distribution data={data} />
      <Prices data={data} />
    </div>
  );
}

function Answers({ data }: { data: Data }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The numbers stand in the upper half.
    const HALF = 0.5;
    const observer = new IntersectionObserver((entries) => {
      const { intersectionRatio, boundingClientRect } = entries.at(-1)!;
      // Below the window they are still to come.
      areNumbersInSight.value = intersectionRatio >= HALF || boundingClientRect.top >= 0;
      // Of a block higher than two windows there is never a half to see.
    }, { threshold: [0, HALF] });
    observer.observe(place.current!);
    return () => {
      observer.disconnect();
      areNumbersInSight.value = true;
    };
  }, []);
  return (
    <div ref={place} class="answers">
      <div class="sides">{sidesOf(data).map((side) => <Answer key={side.which} data={data} side={side} />)}</div>
      <CollectionNote data={data} />
    </div>
  );
}

/** The numbers are for this player, and some of the cards may be missing in them. */
function CollectionNote({ data }: { data: Data }) {
  if (!calculatedSettings.value?.collection) return null;
  const { counted, notThere, unknown } = t.value.collection;
  const skipped = (when: 'then' | 'now') => {
    const { state } = sidesOf(data).find((side) => side.when === when) ?? {};
    return state && 'built' in state ? state.built.skippedCards : 0;
  };
  // What the site does not know at all was not there in an older version either.
  const [then, now] = [skipped('then') - skipped('now'), skipped('now')];
  return <p class="hint collection-note">{sentences(counted, ...(then > 0 ? [notThere(then)] : []), ...(now > 0 ? [unknown(now)] : []))}</p>;
}

function Progress({ data }: { data: Data }) {
  const ready = useReadyText(data);
  const { status, emptyGoal, then } = calculation.value;
  // A failure of earlier settings says nothing about the new ones.
  if (status === 'failed' && !stale.value) return <Failure text={t.value.failed} onRetry={retry} />;
  let text = status === 'running' ? t.value.refining : '';
  if (stale.value) text = t.value.recalculating;
  if (then.kind === 'waiting' && !emptyGoal) text = t.value.calculating;
  return (
    <div class="answer-status">
      <p>{text}</p>
      <p class="visually-hidden" role="status">{ready}</p>
    </div>
  );
}

/** The finished answer in one sentence. It is read aloud once: neither first numbers nor another probability change it. */
function useReadyText(data: Data) {
  return useComputed(() => {
    const { status, emptyGoal } = calculation.value;
    if (stale.value || status !== 'done') return '';
    const { answer, colon, noNumber, packs } = t.value;
    if (emptyGoal) return answer.ready(answer.emptyGoal);
    const answered = answeredSides(data);
    const texts = sidesOf(data).map((side) => {
      const { batches } = answered.find(({ which }) => which === side.which)?.state ?? {};
      const number = batches && summarize(batches, confidence.peek() / 100).packs;
      return `${side.title}${colon}${number === undefined ? noNumber : packs(number)}`;
    });
    return answer.ready(listOf(texts));
  });
}
