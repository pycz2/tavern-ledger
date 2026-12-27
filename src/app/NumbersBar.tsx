// The numbers for the time when the page does not show them. On a narrow screen the answer is far below the forms, so
// they always stand at the lower edge of the window. On a wide one they come when the right page has moved up.

import { signal } from '@preact/signals';

import { formatNumber, t } from '../i18n/index.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import { SideName } from './Answer.tsx';
import type { SideState } from './calc/calculation.ts';
import { sidesOf } from './sides.ts';
import { calculation, confidence, stale } from './state/settings.ts';
import { Icon } from './ui/Icon.tsx';

/** False as soon as the large numbers have left the window at its upper edge. */
export const areNumbersInSight = signal(true);

export function NumbersBar({ data }: { data: Data }) {
  const sides = sidesOf(data);
  // A failure after the first answer leaves its numbers.
  const isFailed = calculation.value.status === 'failed' && !stale.value && sides.some(({ state }) => state.kind === 'waiting');
  return (
    <nav class="numbers-bar" data-needed={!areNumbersInSight.value || undefined} aria-label={t.value.answerTitle}>
      <a href="#answer" aria-busy={stale.value}>
        {isFailed ? <span class="bar-failure"><Icon name="alert" />{t.value.failedShort}</span> : sides.map((side) => (
          <span key={side.which} class={`of-${side.which}`}>
            <SideName side={side} />{' '}<Number state={side.state} />
          </span>
        ))}
      </a>
    </nav>
  );
}

function Number({ state }: { state: SideState }) {
  if (state.kind === 'answer') {
    return <strong class="bar-number">{formatNumber(summarize(state.batches, confidence.value / 100).packs)}</strong>;
  }
  return <strong>{state.kind === 'waiting' && !calculation.value.emptyGoal ? '…' : t.value.noNumber}</strong>;
}
