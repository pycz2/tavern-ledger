// On a narrow screen the answer is far below the forms, so its numbers also stand at the lower edge of the window.

import { formatNumber, t } from '../i18n/index.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import { SideName } from './Answer.tsx';
import type { SideState } from './calc/calculation.ts';
import { sidesOf } from './sides.ts';
import { calculation, confidence, stale } from './state/settings.ts';

export function PhoneBar({ data }: { data: Data }) {
  return (
    <nav class="phone-bar" aria-label={t.value.answerTitle}>
      <a href="#answer" aria-busy={stale.value}>
        {sidesOf(data).map((side) => (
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
