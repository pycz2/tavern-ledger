// What the answer costs in every currency, and the same goal without whole sets.

import { Fragment } from 'preact';

import { formatMoney, formatNumber, formatPercent, t } from '../i18n/index.ts';
import { missingPrice, type NoPrice } from '../model/buildRequest.ts';
import { isCurrencyUsed } from '../model/data.ts';
import { summarize } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import { SideName } from './Answer.tsx';
import type { Alternative } from './calc/calculation.ts';
import { SettingsButton } from './SettingsButton.tsx';
import { type AnsweredSide, answeredSides, type Side, sidesOf } from './sides.ts';
import { calculatedSettings, calculation, confidence, stale } from './state/settings.ts';
import { Section } from './ui/Section.tsx';

/** In the order of the currencies of the settings. */
interface Price {
  packs: number | NoPrice;
  wholeSets: number | NoPrice;
  total: number | NoPrice;
}

export function Prices({ data }: { data: Data }) {
  const sides = answeredSides(data);
  const { currencies = [], goal } = calculatedSettings.value ?? {};
  if (sides.length === 0 || currencies.length === 0) return null;
  const { prices: texts } = t.value;

  const hasWholeSets = sides.some(({ state }) => state.built.fixed.length > 0);
  const others = goal!.percent < 100 && hasWholeSets ? sides.map(withoutWholeSets) : [];
  // After a failure nothing more comes.
  const isCompared = others.length > 0 && !(calculation.value.status === 'failed' && others.includes(null));
  const isUsed = ({ date }: Side, currency: string) => isCurrencyUsed(data, currency, date);
  return (
    <Section title={texts.title} class="prices" aria-busy={stale.value}>
      <p class="hint">{texts.note(formatPercent(confidence.value))}</p>
      <table class="ledger">
        {/* The only column of the newest version needs no name. */}
        {sidesOf(data).length > 1 && (
          <thead>
            <tr>
              <td />
              {sides.map((side) => <th key={side.which} scope="col"><SideName side={side} /></th>)}
            </tr>
          </thead>
        )}
        {currencies.map((currency, i) => {
          const columns = sides.map((side) => ({ side, price: isUsed(side, currency) ? priceOf(side, currency, i) : null }));
          const row = (name: string, part: keyof Price) => (
            <tr>
              <th scope="row">{name}</th>
              {columns.map(({ side, price }) => (price
                ? <td key={side.which}><Sum price={price[part]} currency={currency} when={side.when} /></td>
                // One line says it for all three rows.
                : part === 'total' && <td key={side.which} rowSpan={hasWholeSets ? 3 : 1} class="no-price">{texts.unused[side.when]}</td>))}
            </tr>
          );
          return (
            <tbody key={currency}>
              {row(t.value.currencyNames[currency], 'total')}
              {hasWholeSets && row(texts.packs, 'packs')}
              {hasWholeSets && row(texts.wholeSets, 'wholeSets')}
            </tbody>
          );
        })}
        {isCompared && (
          <tbody class="prices-other">
            <tr><th scope="rowgroup" colSpan={1 + sides.length}>{texts.withoutWholeSets}</th></tr>
            <tr>
              <th scope="row">{texts.packsNeeded}</th>
              {others.map((other, i) => (typeof other === 'string'
                ? <td key={i} rowSpan={1 + currencies.length} class="no-price">{texts.impossible}</td>
                : <td key={i}>{other ? formatNumber(summarize(other.batches, confidence.value / 100).packs) : '…'}</td>))}
            </tr>
            {currencies.map((currency, c) => (
              <tr key={currency}>
                <th scope="row">{t.value.currencyNames[currency]}</th>
                {others.map((other, i) => (
                  <Fragment key={i}>
                    {typeof other !== 'string' && (
                      <td>{other ? <Sum price={packsPrice(other, currency, c)} currency={currency} when={sides[i].when} /> : '…'}</td>
                    )}
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        )}
      </table>
      {isCompared && others.some((other) => other !== 'unreachable') && (
        <SettingsButton change={{ buyAdventures: false, buyMiniSets: false }}>{texts.skipWholeSets}</SettingsButton>
      )}
    </Section>
  );
}

function Sum({ price, currency, when }: { price: number | NoPrice; currency: string; when: Side['when'] }) {
  if (typeof price === 'number') return formatMoney(price, currency);
  return <span class="no-price">{t.value.prices.noPrice[when][price]}</span>;
}

/** Null while it is not known. A side that buys nothing whole is its own answer. */
function withoutWholeSets({ state }: AnsweredSide): Alternative | 'unreachable' | null {
  return state.built.fixed.length === 0 ? state : state.alternative;
}

function packsPrice({ built, batches }: Alternative, currency: string, position: number): number | NoPrice {
  return summarize(batches, confidence.value / 100).costs[position] ?? built.unpricedPacks[currency]!;
}

function priceOf({ state }: AnsweredSide, currency: string, position: number): Price {
  const packs = packsPrice(state, currency, position);
  const wholeSets = sum(state.built.fixed.map(({ prices }) => prices[currency]));
  return { packs, wholeSets, total: sum([packs, wholeSets]) };
}

/** Parts have no sum if one of them has no price. */
function sum(prices: (number | NoPrice)[]): number | NoPrice {
  return missingPrice(prices) ?? prices.reduce<number>((sum, price) => sum + Number(price), 0);
}
