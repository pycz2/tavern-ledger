// The right page: the numbers, the probability and the price. Everything old stays, but pale, until something new comes.

import { useComputed } from '@preact/signals';

import { formatPercent, t } from '../i18n/index.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import { Answer } from './Answer.tsx';
import { Failure } from './Note.tsx';
import { Prices } from './Prices.tsx';
import { answeredSides, sidesOf } from './sides.ts';
import { LEAST_CONFIDENCE, MOST_CONFIDENCE } from './state/link.ts';
import { calculation, confidence, retry, stale } from './state/settings.ts';
import { EmptyGoal } from './Trouble.tsx';
import { Slider } from './ui/Slider.tsx';

export function Result({ data }: { data: Data }) {
  const { emptyGoal } = calculation.value;
  return (
    <div class="result" aria-busy={stale.value}>
      {emptyGoal ? <EmptyGoal data={data} /> : (
        <div class="answers">
          <div class="sides">{sidesOf(data).map((side) => <Answer key={side.which} data={data} side={side} />)}</div>
        </div>
      )}
      <Progress data={data} />
      {answeredSides(data).length > 0 && (
        <Slider
          label={t.value.probability} min={LEAST_CONFIDENCE} max={MOST_CONFIDENCE} value={confidence.value}
          valueText={formatPercent(confidence.value)} onChange={(percent) => { confidence.value = percent; }}
        />
      )}
      <Prices data={data} />
    </div>
  );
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
    const { answer, packs } = t.value;
    if (emptyGoal) return answer.ready(answer.emptyGoal);
    const answered = answeredSides(data);
    const texts = sidesOf(data).map((side) => {
      const { batches } = answered.find(({ which }) => which === side.which)?.state ?? {};
      const number = batches && summarize(batches, confidence.peek() / 100).packs;
      return `${side.title}: ${number === undefined ? answer.noAnswer : packs(number)}.`;
    });
    return answer.ready(texts.join(' '));
  });
}
