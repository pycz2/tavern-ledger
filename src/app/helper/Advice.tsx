// The advice in words: the pack to open next and what to expect of it, or why there is none.

import { formatNumber, formatPercent, formatTenths, gameNames, sentences, t } from '../../i18n/index.ts';
import { bestOffers, missingCards, type Offer, type Scope } from '../../model/advice.ts';
import { currenciesOf, isCurrencyUsed } from '../../model/data.ts';
import { packsToLegendary, today } from '../../model/packRecord.ts';
import type { Data } from '../../model/types.ts';
import { CardName } from '../CardName.tsx';
import { Failure } from '../Note.tsx';
import { packName } from '../packName.ts';
import { advice, lastRecorded, retryAdvice, scope } from '../state/advice.ts';
import { settings } from '../state/settings.ts';
import { Button } from '../ui/Button.tsx';

/** So many missing cards can still be read one by one. */
export const MOST_LISTED = 100;

/** The pack to open next, null if there is none or nobody knows yet. */
export function nextOffer(): Offer | null {
  const advised = advice.value?.advised;
  if (advised?.kind !== 'open') return null;
  const best = bestOffers(advised.offers);
  return best.find(({ id }) => id === lastRecorded.value) ?? best[0] ?? null;
}

/** The currencies that the shop takes today. */
export function currenciesOfShop(data: Data): string[] {
  return currenciesOf(data).filter((currency) => isCurrencyUsed(data, currency, today(data).date));
}

export function Advice({ data }: { data: Data }) {
  const { helper: texts, calculating } = t.value;
  if (advice.value === null) return <p class="advice">{calculating}</p>;
  const { advised, scope: of } = advice.value;
  if (advised === null) return <Failure text={texts.failed} onRetry={retryAdvice} />;
  if (advised.kind === 'reached') {
    const { built, missingCopies } = advised.state;
    // For a part of the goal the player chooses which of the missing cards to craft.
    const toCraft = missingCopies > 0 && built.request.goal.percent === 100 ? missingCards(built) : [];
    return (
      <div class="advice">
        <p><strong>{texts.reached}</strong></p>
        {toCraft.length > 0 && toCraft.length <= MOST_LISTED && <><p>{texts.craft}</p><CardList cards={toCraft} /></>}
      </div>
    );
  }
  const offer = nextOffer();
  if (offer && advised.kind === 'open') return <Next data={data} offer={offer} others={bestOffers(advised.offers).length - 1} />;
  return (
    <div class="advice">
      <p>{advised.kind === 'pack-not-available' ? texts.notThere : texts.useless}</p>
      <CompareShop data={data} scope={of} />
    </div>
  );
}

function Next({ data, offer: { id, own, chance, copies, dust }, others }: {
  data: Data;
  offer: Offer;
  /** So many other packs are as good. */
  others: number;
}) {
  const { helper: texts } = t.value;
  const pack = data.packs.find((pack) => pack.id === id)!;
  const untilLegendary = packsToLegendary(data, settings.value.collection, pack);
  const hints = [
    ...(others > 0 ? [texts.equal(others)] : []),
    ...(untilLegendary !== null ? [texts.legendary(untilLegendary)] : []),
  ];
  return (
    <div class="advice">
      <p class="advice-pack">{packName(pack, gameNames.value, t.value)}</p>
      <p>
        {sentences(
          ...(own > 0 ? [texts.own(own)] : []),
          texts.nextPack(formatPercent(Math.round(chance * 100)), formatTenths(copies), formatNumber(Math.round(dust))),
        )}
      </p>
      {hints.length > 0 && <p class="hint">{sentences(...hints)}</p>}
    </div>
  );
}

/** Perhaps other packs help. */
function CompareShop({ data, scope: of }: { data: Data; scope: Scope }) {
  if (of !== 'settings') return null;
  const currencies = currenciesOfShop(data);
  const currency = settings.value.currencies.find((code) => currencies.includes(code)) ?? currencies[0];
  return (
    <Button
      onClick={() => {
        scope.value = { currency };
      }}
    >
      {scopeText({ currency })}
    </Button>
  );
}

export function scopeText(of: Scope): string {
  const { helper: texts, sources } = t.value;
  return of === 'settings' ? texts.ofSettings : texts.ofShop(sources.estimates.inCurrency[of.currency]);
}

/** Cards with the number of copies, if it is more than one. */
export function CardList({ cards }: { cards: { id: number; copies: number }[] }) {
  return (
    <ul class="card-names">
      {cards.map(({ id, copies }) => (
        <li key={id}><CardName id={id} />{copies > 1 && <span class="copies-left">&times;{formatNumber(copies)}</span>}</li>
      ))}
    </ul>
  );
}
