// One set in the window of the collection: how many copies of each rarity, and its cards when somebody opens it.

import type { TargetedFocusEvent } from 'preact';
import { useId, useMemo, useRef, useState } from 'preact/hooks';

import { formatNumber, gameNames, t } from '../../i18n/index.ts';
import type { Collection } from '../../model/buildRequest.ts';
import { isEmpty, leastCopies, NO_COLLECTION, type Total, withCopies, without } from '../../model/collection.ts';
import { RARITIES } from '../../model/data.ts';
import type { CardSpan, Data, Rarity } from '../../model/types.ts';
import { useCardNames } from '../cardNames.ts';
import { edit, editMany } from '../state/collection.ts';
import { locale } from '../state/preferences.ts';
import { settings } from '../state/settings.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { NumberInput } from '../ui/NumberField.tsx';
import { classes } from '../ui/root.ts';
import { CardList, KindMark } from './CardList.tsx';
import { sorted } from './shelf.ts';

export function SetRow({ data, set, cards, totals }: {
  data: Data;
  set: string;
  cards: CardSpan[];
  totals: Record<Rarity, Total>;
}) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const { name } = gameNames.value.sets[set];
  const { collection: texts, rarityNames } = t.value;
  const all = Object.values(totals);
  const [copies, most] = (['copies', 'most'] as const).map((key) => all.reduce((sum, total) => sum + total[key], 0));
  const isFull = copies === most;
  return (
    <li class={classes('set-row', isOpen && 'is-open')}>
      <div class="set-head">
        <h4>
          <button type="button" class="set-name" aria-expanded={isOpen} aria-controls={id} onClick={() => setOpen(!isOpen)}>
            <Icon name="caret" />
            <span>
              {name}
              <span class="hint">{texts.copiesOf(formatNumber(copies), formatNumber(most))}</span>
            </span>
            <span class="set-fill" style={{ '--filled': most === 0 ? 0 : copies / most }} />
          </button>
        </h4>
        <div class="set-copies">
          {RARITIES.map((rarity) => (totals[rarity].most === 0 ? <span key={rarity} /> : (
            <CopiesField
              key={rarity} rarity={rarity} label={`${name}, ${rarityNames[rarity]}`} total={totals[rarity]}
              cards={cards.filter((card) => card.rarity === rarity)}
            />
          )))}
        </div>
        <ManyButton isAll={!isFull} cards={cards} name={name} />
      </div>
      <div id={id} class="set-cards" hidden={!isOpen}>
        {isOpen && <SetCards data={data} cards={cards} />}
      </div>
    </li>
  );
}

/** Marks every card or none. The words are short, and the label says which cards are meant. */
function ManyButton({ isAll, cards, name }: { isAll: boolean; cards: CardSpan[]; name: string }) {
  const { all, none } = t.value.collection;
  const label = isAll ? all : none;
  return (
    <Button
      class="many" aria-label={`${label}: ${name}`}
      onClick={() => editMany(
        (collection) => (isAll ? withCopies(collection, cards, Infinity) : without(collection, cards)),
        { kind: isAll ? 'all' : 'none', cards: name },
      )}
    >
      {label}
    </Button>
  );
}

function CopiesField({ rarity, label, total: { copies, most }, cards }: {
  rarity: Rarity;
  label: string;
  total: Total;
  cards: CardSpan[];
}) {
  const collection = settings.value.collection ?? NO_COLLECTION;
  const ofGoal = cards.filter(({ gift }) => gift !== 'normal');
  /**
   * The collection when the player came to the field. Who types 75 passes 7, and that must not take away the marks of
   * single cards. `mine` is what the field has made of it: if there is another one now, a file or another tab brought it.
   */
  const typing = useRef<{ start: Collection; mine: Collection } | null>(null);
  const change = (next: number) => edit((now) => {
    const start = typing.current?.mine === now ? typing.current.start : now;
    const cards = { ...now.cards };
    for (const { id } of ofGoal) {
      if (start.cards[id]) cards[id] = start.cards[id];
      else delete cards[id];
    }
    const mine = withCopies({ ...now, cards }, ofGoal, next);
    if (typing.current) typing.current = { start, mine: isEmpty(mine) ? NO_COLLECTION : mine };
    return mine;
  });
  const { of } = t.value.collection;
  return (
    <label
      class="copies"
      onFocusIn={({ target }: TargetedFocusEvent<HTMLElement>) => {
        typing.current = { start: collection, mine: collection };
        // The new number takes the place of the old one.
        (target as HTMLInputElement).select();
      }}
      onFocusOut={() => {
        typing.current = null;
      }}
    >
      <Icon name={rarity} />
      <NumberInput
        aria-label={`${label}: ${of(formatNumber(most))}`} min={leastCopies(collection, ofGoal)} max={most} value={copies}
        onChange={change}
      />
      <span class="copies-of" aria-hidden="true">{of(formatNumber(most))}</span>
    </label>
  );
}

function SetCards({ data, cards }: { data: Data; cards: CardSpan[] }) {
  const { names } = useCardNames();
  const language = locale.value;
  const game = gameNames.value;
  const { collection: texts, rarityNames } = t.value;
  const inOrder = useMemo(() => sorted(cards, names, game, language), [cards, names, game, language]);
  // The same objects again and again, so a click on one card does not draw all of them.
  return useMemo(() => (
    <>
      <ul class="collection-legend">
        {(['normal', 'golden', 'signature'] as const).map((kind) => <li key={kind}><KindMark kind={kind} isOn />{texts.kinds[kind]}</li>)}
      </ul>
      <p class="hint keys-hint">{texts.keys}</p>
      {RARITIES.map((rarity) => {
        const ofRarity = inOrder.filter((card) => card.rarity === rarity);
        return ofRarity.length > 0 && (
          <section key={rarity} class="set-rarity">
            <div class="set-rarity-head">
              <h5><Icon name={rarity} />{rarityNames[rarity]}</h5>
              <ManyButton isAll cards={ofRarity} name={rarityNames[rarity]} />
              <ManyButton isAll={false} cards={ofRarity} name={rarityNames[rarity]} />
            </div>
            <CardList data={data} cards={ofRarity} label={rarityNames[rarity]} />
          </section>
        );
      })}
    </>
  ), [data, inOrder, texts]);
}
