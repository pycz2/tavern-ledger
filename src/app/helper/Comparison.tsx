// All packs of the comparison with a bar for each: how much closer it brings the goal.

import { formatMoney, formatPercent, gameNames, t } from '../../i18n/index.ts';
import { currenciesOfShop, type Offer, type Scope } from '../../model/advice.ts';
import type { Data } from '../../model/types.ts';
import { packName } from '../packName.ts';
import { advice, scope } from '../state/advice.ts';
import { Disclosure } from '../ui/Disclosure.tsx';
import { Section } from '../ui/Section.tsx';
import { Select } from '../ui/Select.tsx';
import { scopeText } from './Advice.tsx';

/** So many packs are shown at once. */
const FIRST_ROWS = 8;

export function Comparison({ data }: { data: Data }) {
  const { helper: texts, plan } = t.value;
  const scopes: Scope[] = ['settings', ...currenciesOfShop(data).map((currency) => ({ currency }))];
  const keyOf = (of: Scope) => (of === 'settings' ? of : of.currency);
  const { advised, scope: of } = advice.value ?? {};
  const offers = advised?.kind === 'open' ? advised.offers : [];
  // One pack has nothing to compare with.
  const rows = offers.length > 1 && offers.some(({ worth }) => worth > 0) ? offers : [];
  // Dozens of packs in the shop have almost nothing to do with a small goal.
  const first = rows.slice(0, FIRST_ROWS).filter(({ own, worth }) => own > 0 || worth >= 0.01);
  const rest = rows.filter((offer) => !first.includes(offer));
  const list = (offers: Offer[]) => (
    <ul class="plan-rows">
      {offers.map((offer) => <Row key={offer.id} data={data} offer={offer} scope={of!} />)}
    </ul>
  );
  return (
    <Section title={texts.comparison} class="comparison">
      <Select
        label={texts.compare} value={keyOf(scope.value)} options={scopes.map((of) => ({ value: keyOf(of), label: scopeText(of) }))}
        onChange={(key) => {
          scope.value = key === 'settings' ? key : { currency: key };
        }}
      />
      {rows.length > 0 && (
        <>
          <p class="hint">{of === 'settings' ? texts.perPack : texts.perPrice}</p>
          {list(first)}
          {rest.length > 0 && <Disclosure summary={plan.more(rest.length)}>{list(rest)}</Disclosure>}
        </>
      )}
    </Section>
  );
}

function Row({ data, offer: { id, own, worth, price }, scope: of }: { data: Data; offer: Offer; scope: Scope }) {
  const { helper: texts } = t.value;
  return (
    <li class="plan-row">
      <span class="plan-name">
        {packName(data.packs.find((pack) => pack.id === id)!, gameNames.value, t.value)}
        {of !== 'settings' && price !== null && <span class="hint">{texts.price(formatMoney(price, of.currency))}</span>}
        {own > 0 && <span class="hint">{texts.own(own)}</span>}
      </span>
      <span class="plan-bar of-now" style={{ '--share': String(worth) }}>
        <span class="plan-count">{formatPercent(Math.round(worth * 100))}</span>
      </span>
    </li>
  );
}
