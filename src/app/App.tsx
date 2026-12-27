// The page. It is plain for now and only shows that everything works together.

import { useId } from 'preact/hooks';

import { formatDate, t } from '../i18n/index.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import type { SideState } from './calc/calculation.ts';
import { calculation, confidence, hasLinkFlaws, retry, settings, stale, update } from './state/settings.ts';

export function App({ data }: { data: Data }) {
  const id = useId();
  const versions = data.versions.toReversed();
  return (
    <main>
      <h1>{t.value.name}</h1>
      {hasLinkFlaws.value && <p>{t.value.linkFlaws}</p>}
      <p>
        <label for={id}>{t.value.version}</label>{' '}
        <select
          id={id} value={settings.value.version}
          onChange={({ currentTarget }) => update({ version: currentTarget.value })}
        >
          {versions.map(({ id, date }) => <option key={id} value={id}>{formatDate(date)}</option>)}
        </select>
      </p>
      <Answers isNewest={settings.value.version === versions[0].id} />
      <Progress />
    </main>
  );
}

function Answers({ isNewest }: { isNewest: boolean }) {
  const { emptyGoal, same, then, now } = calculation.value;
  if (emptyGoal) return <p>{t.value.emptyGoal}</p>;
  if (same) return <Side title={isNewest ? t.value.today : t.value.thenAndNow} side={then} />;
  return (
    <>
      <Side title={t.value.then} side={then} />
      <Side title={t.value.now} side={now} />
    </>
  );
}

function Progress() {
  const { status, emptyGoal, then } = calculation.value;
  // A failure of earlier settings says nothing about the new ones.
  if (status === 'failed' && !stale.value) return <Failure text={t.value.failed} onRetry={retry} />;
  let text = status === 'running' ? t.value.refining : t.value.done;
  if (stale.value) text = t.value.recalculating;
  if (then.kind === 'waiting' && !emptyGoal) text = t.value.calculating;
  return <p role="status">{text}</p>;
}

/** While `aria-busy` is true, the answer belongs to earlier settings. */
function Side({ title, side }: { title: string; side: SideState }) {
  const id = useId();
  return (
    <section aria-labelledby={id} aria-busy={stale.value}>
      <h2 id={id}>{title}</h2>
      <SideText side={side} />
    </section>
  );
}

function SideText({ side }: { side: SideState }) {
  switch (side.kind) {
    case 'waiting': return <p>…</p>;
    case 'missing-packs': return <p>{t.value.missingPacks}</p>;
    case 'unreachable': return <p>{t.value.unreachable(side.missingCopies)}</p>;
    case 'answer': return (
      <p>
        <strong>{t.value.packs(summarize(side.batches, confidence.value / 100).packs)}</strong>
        {`, ${t.value.enough(confidence.value)}, ${t.value.trials(side.trials)}`}
      </p>
    );
  }
}

/** Says what went wrong and offers to do it again. */
export function Failure({ text, onRetry }: { text: string; onRetry(): void }) {
  return (
    <div role="alert">
      <p>{text}</p>
      <button type="button" onClick={onRetry}>{t.value.retry}</button>
    </div>
  );
}
