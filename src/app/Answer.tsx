// One column of the answer: a large number, or what stands in its way.

import { useId } from 'preact/hooks';

import { formatNumber, formatPercent, formatTenths, t } from '../i18n/index.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import { Note } from './Note.tsx';
import type { AnsweredSide, Side } from './sides.ts';
import { calculatedSettings, confidence, stale } from './state/settings.ts';
import { Trouble } from './Trouble.tsx';

/** While `aria-busy` is true, the answer belongs to earlier settings. */
export function Answer({ data, side }: { data: Data; side: Side }) {
  const id = useId();
  const { which, rules, state } = side;
  return (
    <section class={`side of-${which}`} aria-labelledby={id} aria-busy={stale.value}>
      <h3 id={id} class="side-title"><SideName side={side} /></h3>
      {rules !== undefined && <p class="hint">{rules}</p>}
      {state.kind === 'waiting' && <Figure text="…" />}
      {state.kind === 'answer' && <Numbers state={state} />}
      {(state.kind === 'missing-packs' || state.kind === 'unreachable') && <Trouble data={data} side={state} when={side.when} />}
    </section>
  );
}

/** The title of a side after a drop of its ink. */
export function SideName({ side: { which, title } }: { side: Pick<Side, 'which' | 'title'> }) {
  return <span class={`side-name of-${which}`}><span class="ink-mark" />{title}</span>;
}

function Numbers({ state: { built, batches, trials } }: { state: AnsweredSide['state'] }) {
  const { packs, low, high, mean } = summarize(batches, confidence.value / 100);
  const { answer, enough, packsWord, trials: basedOn, collection: texts } = t.value;
  // Not even the unluckiest player has to buy a pack.
  const isFree = mean === 0;
  const { extraPacks, collection } = calculatedSettings.value!;
  // With packs of the player's own nobody can tell what was enough.
  const hasNoPacks = extraPacks.length === 0;
  let reason = built.fixed.length > 0 ? answer.wholeSetsAreEnough : null;
  if (collection) reason = built.fixed.length > 0 ? texts.wholeSetsAreEnough : texts.isEnough;
  return (
    <>
      <strong class="number">
        <Figure text={formatNumber(packs)} />{' '}<span class="number-unit">{packsWord(packs)}</span>
      </strong>
      <p>{isFree ? answer.nothingToBuy : enough(formatPercent(confidence.value))}</p>
      {isFree && hasNoPacks && reason && <p class="hint">{reason}</p>}
      {!isFree && <p class="hint">{answer.average(formatTenths(mean))}</p>}
      {!isFree && (
        <p class="hint side-error">{low === high ? answer.smallError : answer.error(formatNumber(low), formatNumber(high))}</p>
      )}
      <p class="hint">{basedOn(trials)}</p>
      {built.onlyDust && packs > 0 && <Note>{answer.onlyDust}</Note>}
    </>
  );
}

function Figure({ text }: { text: string }) {
  return <span class="number-figure" style={{ '--length': String(text.length) }}><span>{text}</span></span>;
}
