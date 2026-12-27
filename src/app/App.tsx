// What stands on the pages: the choice of the player on the left, the answer on the right.

import type { ComponentChildren } from 'preact';
import { useId, useMemo } from 'preact/hooks';

import { formatNumber, t } from '../i18n/index.ts';
import { availabilityAt } from '../model/availability.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import type { SideState } from './calc/calculation.ts';
import { DustForm } from './DustForm.tsx';
import { Frame } from './Frame.tsx';
import { GoalForm } from './GoalForm.tsx';
import { PacksForm } from './PacksForm.tsx';
import { calculation, confidence, hasLinkFlaws, retry, settings, stale } from './state/settings.ts';
import { Timeline } from './Timeline.tsx';
import { Button } from './ui/Button.tsx';
import { Icon } from './ui/Icon.tsx';

export function App({ data }: { data: Data }) {
  const { version } = settings.value;
  const available = useMemo(() => availabilityAt(data, version), [data, version]);
  return (
    <Frame
      timeline={<Timeline data={data} />}
      goal={(
        <>
          {hasLinkFlaws.value && <Note>{t.value.linkFlaws}</Note>}
          <GoalForm data={data} available={available} />
          <PacksForm data={data} available={available} />
          <DustForm available={available} />
        </>
      )}
      answer={(
        <>
          <Answers isNewest={version === data.versions.at(-1)!.id} />
          <Progress />
        </>
      )}
    />
  );
}

function Answers({ isNewest }: { isNewest: boolean }) {
  const { emptyGoal, same, then, now } = calculation.value;
  if (emptyGoal) return <Note>{t.value.emptyGoal}</Note>;
  return (
    <div class="answers">
      <div class="sides">
        {isNewest && <Side which="now" title={t.value.today} side={then} />}
        {!isNewest && same && <Side which="both" title={t.value.thenAndNow} rules={t.value.rulesOfBoth} side={then} />}
        {!isNewest && !same && <Side which="then" title={t.value.then} rules={t.value.rulesOfThen} side={then} />}
        {!isNewest && !same && <Side which="now" title={t.value.now} rules={t.value.rulesOfNow} side={now} />}
      </div>
    </div>
  );
}

function Progress() {
  const { status, emptyGoal, then } = calculation.value;
  // A failure of earlier settings says nothing about the new ones.
  if (status === 'failed' && !stale.value) return <Failure text={t.value.failed} onRetry={retry} />;
  let text = status === 'running' ? t.value.refining : t.value.done;
  if (stale.value) text = t.value.recalculating;
  if (then.kind === 'waiting' && !emptyGoal) text = t.value.calculating;
  // Who sees the page sees that it is ready. The others hear it.
  const isSeen = text !== t.value.done;
  return <p class="answer-status" role="status"><span class={isSeen ? undefined : 'visually-hidden'}>{text}</span></p>;
}

/** While `aria-busy` is true, the answer belongs to earlier settings. */
function Side({ which, title, rules, side }: {
  which: 'then' | 'now' | 'both';
  title: string;
  rules?: string;
  side: SideState;
}) {
  const id = useId();
  return (
    <section class={`side side-${which}`} aria-labelledby={id} aria-busy={stale.value}>
      <h3 id={id} class="side-title"><span class="ink-mark" />{title}</h3>
      {rules !== undefined && <p class="hint">{rules}</p>}
      <SideText side={side} />
    </section>
  );
}

function SideText({ side }: { side: SideState }) {
  switch (side.kind) {
    case 'waiting': return <Figure text="…" />;
    case 'missing-packs': return <p>{t.value.missingPacks}</p>;
    case 'unreachable': return <p>{t.value.unreachable(side.missingCopies)}</p>;
    case 'answer': {
      const { packs } = summarize(side.batches, confidence.value / 100);
      return (
        <>
          <strong class="number">
            <Figure text={formatNumber(packs)} />{' '}<span class="number-unit">{t.value.packsWord(packs)}</span>
          </strong>
          <p>{t.value.enough(confidence.value)}</p>
          <p class="hint">{t.value.trials(side.trials)}</p>
        </>
      );
    }
  }
}

function Figure({ text }: { text: string }) {
  return <span class="number-figure" style={{ '--length': String(text.length) }}><span>{text}</span></span>;
}

function Note({ children }: { children: ComponentChildren }) {
  return <p class="note"><Icon name="alert" /><span>{children}</span></p>;
}

/** Says what went wrong and offers to do it again. */
export function Failure({ text, onRetry }: { text: string; onRetry(): void }) {
  return (
    <div role="alert">
      <Note>{text}</Note>
      <Button kind="solid" onClick={onRetry}>{t.value.retry}</Button>
    </div>
  );
}
