// The adventures and mini-sets that the player buys whole, with their prices.

import { formatMoney, gameNames, t } from '../i18n/index.ts';
import type { Built } from '../model/buildRequest.ts';
import type { Data } from '../model/types.ts';
import { SideName } from './Answer.tsx';
import { type AnsweredSide, answeredSides, sidesOf } from './sides.ts';
import { calculatedSettings, stale } from './state/settings.ts';
import { Disclosure } from './ui/Disclosure.tsx';
import { classes } from './ui/root.ts';
import { Section } from './ui/Section.tsx';

/** So many sets are shown at once. */
const FIRST_SETS = 10;

type Fixed = Built['fixed'][number];

/** One set and the sides on which the player buys it. */
interface Bought extends Pick<Fixed, 'set' | 'what'> {
  sides: { side: AnsweredSide; prices: Fixed['prices'] }[];
}

export function WholeSets({ data }: { data: Data }) {
  const sets = boughtSets(answeredSides(data));
  if (sets.length === 0) return null;
  const { wholeSets: texts } = t.value;
  const table = (part: Bought[]) => <Table sets={part} isNamed={sidesOf(data).length > 1} />;
  return (
    <Section title={texts.title} class="whole-sets" aria-busy={stale.value}>
      <p class="hint">{texts.note}</p>
      {table(sets.slice(0, FIRST_SETS))}
      {sets.length > FIRST_SETS && (
        <Disclosure summary={texts.more(sets.length - FIRST_SETS)}>{table(sets.slice(FIRST_SETS))}</Disclosure>
      )}
    </Section>
  );
}

function Table({ sets, isNamed }: { sets: Bought[]; isNamed: boolean }) {
  const { currencies } = calculatedSettings.value!;
  const { wholeSets: texts, prices: priceTexts } = t.value;
  const cells = ({ side, prices }: Bought['sides'][number]) => currencies.map((currency) => {
    const price = prices[currency];
    return (
      <td key={currency}>
        {typeof price === 'number'
          ? formatMoney(price, currency)
          : <span class="no-price">{priceTexts.noPrice[side.when][price]}</span>}
      </td>
    );
  });
  return (
    // With many currencies the table is wider than a phone. The keyboard has to reach the part that is out of sight.
    <div class={classes('table-scroll', currencies.length > 3 && 'is-dense')} role="group" aria-label={texts.title} tabIndex={0}>
      <table class="ledger" style={{ '--columns': String(currencies.length) }}>
        <thead>
          <tr>
            <th scope="col">{texts.set}</th>
            {currencies.map((currency) => <th key={currency} scope="col">{priceTexts.currencies[currency]}</th>)}
          </tr>
        </thead>
        {(['adventure', 'mini-set'] as const).map((what) => {
          const ofKind = sets.filter((set) => set.what === what);
          return ofKind.length > 0 && (
            <tbody key={what}>
              <tr class="whole-sets-kind"><th scope="rowgroup" colSpan={1 + currencies.length}>{texts.kinds[what]}</th></tr>
              {ofKind.map(({ set, sides }) => {
                const { name } = gameNames.value.sets[set];
                if (!isNamed) return <tr key={set}><th scope="row">{name}</th>{cells(sides[0])}</tr>;
                return [
                  <tr key={set}><th scope="rowgroup" colSpan={1 + currencies.length}>{name}</th></tr>,
                  ...sides.map((bought) => (
                    <tr key={`${set}, ${bought.side.which}`} class="whole-sets-side">
                      <th scope="row"><SideName side={bought.side} /></th>
                      {cells(bought)}
                    </tr>
                  )),
                ];
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

/** First the adventures, then the mini-sets, each kind in the order of the data. */
function boughtSets(sides: AnsweredSide[]): Bought[] {
  const sets = new Map<string, Bought>();
  for (const side of sides) {
    for (const { set, what, prices } of side.state.built.fixed) {
      const bought = sets.get(`${what}:${set}`) ?? { set, what, sides: [] };
      bought.sides.push({ side, prices });
      sets.set(`${what}:${set}`, bought);
    }
  }
  const all = [...sets.values()];
  return [...all.filter(({ what }) => what === 'adventure'), ...all.filter(({ what }) => what === 'mini-set')];
}
