// The window for the time when the player opens packs: the advice, the pack that was opened, and how far the goal is.

import { useEffect } from 'preact/hooks';

import { formatNumber, t } from '../../i18n/index.ts';
import { type GoalState, missingCards } from '../../model/advice.ts';
import type { Data } from '../../model/types.ts';
import { NewsLine } from '../collection/NewsLine.tsx';
import { advice, isHelperOpen, scope } from '../state/advice.ts';
import { settings } from '../state/settings.ts';
import { Disclosure } from '../ui/Disclosure.tsx';
import { Section } from '../ui/Section.tsx';
import { Window } from '../ui/Window.tsx';
import { Advice, CardList, MOST_LISTED } from './Advice.tsx';
import { Comparison } from './Comparison.tsx';
import { RecordForm } from './RecordForm.tsx';

export function HelperWindow({ data, onClose }: { data: Data; onClose(): void }) {
  useEffect(() => {
    isHelperOpen.value = true;
    return () => {
      isHelperOpen.value = false;
    };
  }, []);
  const { helper: texts } = t.value;
  const { advised } = advice.value ?? {};
  return (
    <Window title={texts.title} class="helper-window" footer={<NewsLine />} onClose={onClose}>
      <div class="helper" aria-busy={isAdviceStale()}>
        <div>
          <Advice data={data} />
          <RecordForm data={data} />
        </div>
        <div>
          <Comparison data={data} />
          {advised && 'state' in advised && <State state={advised.state} />}
          <Disclosure class="helper-how" summary={texts.how}>
            {[texts.howText, texts.howTimers, texts.howSets, texts.howReload].map((text) => <p key={text}>{text}</p>)}
          </Disclosure>
        </div>
      </div>
    </Window>
  );
}

/** The advice belongs to earlier settings, and a new one is on its way. */
export function isAdviceStale(): boolean {
  return advice.value !== null && (advice.value.settings !== settings.value || advice.value.scope !== scope.value);
}

function State({ state: { built, missingCopies, dust, craftCost } }: { state: GoalState }) {
  const { helper: texts } = t.value;
  const cards = missingCards(built);
  const rows: [name: string, value: number][] = [[texts.missing, missingCopies]];
  if (built.request.dust !== 'off') {
    rows.push([texts.dust, dust]);
    if (craftCost !== null && missingCopies > 0) rows.push([texts.cost, craftCost]);
  }
  return (
    <Section title={texts.state} class="goal-state">
      <table class="ledger">
        <tbody>
          {rows.map(([name, value]) => <tr key={name}><th scope="row">{name}</th><td>{formatNumber(value)}</td></tr>)}
        </tbody>
      </table>
      {cards.length > 0 && cards.length <= MOST_LISTED && (
        <Disclosure summary={texts.missingCards(cards.length)}><CardList cards={cards} /></Disclosure>
      )}
    </Section>
  );
}
