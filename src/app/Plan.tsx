// How many packs of each kind the player buys, the most needed ones on top.

import { formatNumber, formatTenths, gameNames, t } from '../i18n/index.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import { SideName } from './Answer.tsx';
import { packName } from './packName.ts';
import { type AnsweredSide, answeredSides, sidesOf } from './sides.ts';
import { stale } from './state/settings.ts';
import { Disclosure } from './ui/Disclosure.tsx';
import { Section } from './ui/Section.tsx';

/** So many kinds of packs are shown at once. */
const FIRST_ROWS = 10;

interface Row {
  /** `Pack.id`. */
  id: string;
  /** For each side the mean number of these packs. */
  counts: number[];
}

export function Plan({ data }: { data: Data }) {
  const sides = answeredSides(data);
  const rows = rowsOf(sides);
  if (rows.length === 0) return null;
  const { plan } = t.value;
  const isNamed = sidesOf(data).length > 1;
  // The bars of all rows have one scale, the hidden ones too.
  const most = Math.max(...rows.flatMap(({ counts }) => counts));
  const list = (part: Row[]) => (
    <ul class="plan-rows">
      {part.map(({ id, counts }) => (
        <li key={id} class="plan-row">
          <span class="plan-name">{packName(data.packs.find((pack) => pack.id === id)!, gameNames.value, t.value)}</span>
          <span class="plan-bars">
            {sides.map(({ which, title }, i) => (
              <span key={which} class={`plan-bar of-${which}`} style={{ '--share': String(counts[i] / most) }}>
                {isNamed && <span class="visually-hidden">{title}: </span>}
                <span class="plan-count">{countText(counts[i])}</span>{' '}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <Section title={plan.title} class="plan" aria-busy={stale.value}>
      <p class="hint">{plan.explanation}</p>
      {/* Who hears the page gets the name of the side with every number. */}
      {isNamed && <p class="plan-sides" aria-hidden="true">{sides.map((side) => <SideName key={side.which} side={side} />)}</p>}
      {list(rows.slice(0, FIRST_ROWS))}
      {rows.length > FIRST_ROWS && (
        <Disclosure summary={plan.more(rows.length - FIRST_ROWS)}>{list(rows.slice(FIRST_ROWS))}</Disclosure>
      )}
    </Section>
  );
}

/** Packs that the player already has are not here: the trials open them all, but nobody buys them. */
function rowsOf(sides: AnsweredSide[]): Row[] {
  const rows = new Map<string, number[]>();
  sides.forEach(({ state: { built, batches } }, side) => {
    const { byKind } = summarize(batches, 1);
    built.packIds.forEach((id, kind) => {
      const counts = rows.get(id) ?? sides.map(() => 0);
      counts[side] = byKind[kind] - built.request.packs[kind].gift;
      rows.set(id, counts);
    });
  });
  const total = ({ counts }: Row) => counts.reduce((sum, count) => sum + count, 0);
  return [...rows].map(([id, counts]) => ({ id, counts }))
    .filter((row) => total(row) > 0)
    .sort((a, b) => total(b) - total(a));
}

function countText(count: number): string {
  if (count === 0) return formatNumber(0);
  return count < 0.05 ? t.value.plan.lessThan(formatTenths(0.1)) : formatTenths(count);
}
