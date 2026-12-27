// What was in an opened pack: the player finds each card by its name, and the whole pack goes to the collection.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { gameNames, t } from '../../i18n/index.ts';
import { neededOf } from '../../model/advice.ts';
import { packsAt } from '../../model/data.ts';
import {
  cardsOfPack, type Drawn, mostCards, qualitiesIn, sinceLegendary, today, withLegendaryTimer,
} from '../../model/packRecord.ts';
import type { CardSpan, Data, Pack, Quality } from '../../model/types.ts';
import { CardName } from '../CardName.tsx';
import { useCardNames } from '../cardNames.ts';
import { CardList, KindMark } from '../collection/CardList.tsx';
import { findCards } from '../collection/shelf.ts';
import { Failure } from '../Note.tsx';
import { packName } from '../packName.ts';
import { advice, lastRecorded } from '../state/advice.ts';
import { edit, recordPack } from '../state/collection.ts';
import { settings } from '../state/settings.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { NumberField } from '../ui/NumberField.tsx';
import { SearchField } from '../ui/SearchField.tsx';
import { Select } from '../ui/Select.tsx';
import { nextOffer } from './Advice.tsx';
import { packOptions } from './packOptions.ts';

/** So many cards are shown for one search. */
const MOST_FOUND = 6;

export function RecordForm({ data }: { data: Data }) {
  const packs = useMemo(() => packsAt(data, today(data).date), [data]);
  const options = packOptions(data, packs);
  /**
   * The form follows the advice only until the player begins. A pack that changes by itself between two packs, while the
   * next card is being typed, would get cards of another one.
   */
  const [choice, setChoice] = useState<string | null>(null);
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  const [text, setText] = useState('');
  const advisedId = nextOffer()?.id;
  const id = choice ?? advisedId ?? lastRecorded.value ?? options[0].value;
  const pack = packs.find((pack) => pack.id === id)!;

  const field = useRef<HTMLInputElement>(null);
  const saving = useRef<HTMLDivElement>(null);
  const isFull = drawn.length >= mostCards(pack);
  // The field goes away with the last card, and the next thing to do is to save.
  useEffect(() => {
    if (isFull) saving.current!.querySelector('button')!.focus();
  }, [isFull]);

  const advised = advice.value?.advised;
  const built = advised && 'state' in advised ? advised.state.built : null;
  const needed = useMemo(() => (built ? neededOf(built, drawn) : []), [built, drawn]);

  const add = (card: Drawn) => {
    setChoice(id);
    setDrawn([...drawn, card]);
    setText('');
    field.current?.focus();
  };
  const remove = (at: number) => {
    setDrawn(drawn.filter((_, i) => i !== at));
    // The button goes away with its row, and the field can only just have come back.
    setTimeout(() => field.current?.focus());
  };
  const save = () => {
    recordPack(data, pack, drawn, { pack: packName(pack, gameNames.value, t.value), copies: needed.filter(Boolean).length });
    lastRecorded.value = pack.id;
    setChoice(id);
    setDrawn([]);
    setText('');
    setTimeout(() => field.current?.focus());
  };
  const { helper: texts } = t.value;
  return (
    <section class="section record">
      <div class="section-head"><h3>{texts.record}</h3></div>
      <Select
        label={t.value.pack} options={options} value={id}
        onChange={(id) => {
          setChoice(id);
          // The cards of one pack are not in another.
          if (id !== pack.id) setDrawn([]);
        }}
      />
      {advisedId !== undefined && advisedId !== id && drawn.length === 0 && (
        <Button
          class="record-switch"
          onClick={() => {
            setChoice(advisedId);
            setText('');
            // This button is gone now.
            setTimeout(() => field.current?.focus());
          }}
        >
          {texts.switchTo(packName(packs.find((pack) => pack.id === advisedId)!, gameNames.value, t.value))}
        </Button>
      )}
      {!isFull && (
        <CardSearch
          key={`cards-${id}`} data={data} pack={pack} text={text} field={field} onAdd={add}
          onText={(next) => {
            setChoice(id);
            setText(next);
          }}
        />
      )}
      <DrawnCards drawn={drawn} needed={needed} onRemove={remove} />
      <div ref={saving} class="record-save">
        <Button kind={drawn.length > 0 ? 'solid' : 'quiet'} onClick={save}>{drawn.length > 0 ? texts.save : texts.saveEmpty}</Button>
        <p class="hint">{texts.hint}</p>
      </div>
      <Timer key={`timer-${id}`} data={data} pack={pack} />
    </section>
  );
}

function CardSearch({ data, pack, text, field, onText, onAdd }: {
  data: Data;
  pack: Pack;
  text: string;
  field: { current: HTMLInputElement | null };
  onText(next: string): void;
  onAdd(card: Drawn): void;
}) {
  const { names, isFailed, retry } = useCardNames();
  const { helper: texts, collection, trouble } = t.value;
  const cards = useMemo(() => cardsOfPack(data, pack), [data, pack]);
  const found = useMemo(() => findCards(text, cards, names), [text, cards, names]);
  const shown = found.slice(0, MOST_FOUND);
  /** The copies that such packs can have. Most lists have two columns then, and the names get the room. */
  const ofPack = useMemo(() => {
    const all = new Set(cards.flatMap((card) => qualitiesIn(data, pack, card)));
    return (['normal', 'golden', 'signature'] as const).filter((quality) => all.has(quality));
  }, [data, pack, cards]);
  const isMixed = cards.some(({ set }) => set !== cards[0].set);

  // The buttons must not be new ones with every letter.
  const latest = useRef(onAdd);
  latest.current = onAdd;
  const Marks = useMemo(() => ({ card, name }: { card: CardSpan; name: string }) => (
    <>
      {ofPack.map((quality) => (qualitiesIn(data, pack, card).includes(quality)
        ? <AddMark key={quality} card={card} name={name} quality={quality} onAdd={(drawn) => latest.current(drawn)} />
        : <span key={quality} />))}
    </>
  ), [data, pack, ofPack]);
  if (isFailed) return <Failure text={trouble.cardNamesFailed} onRetry={retry} />;
  return (
    <div class="record-search">
      <SearchField
        label={texts.card} value={text} onChange={onText} field={field}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || shown.length === 0) return;
          event.preventDefault();
          onAdd({ id: shown[0].id, quality: qualitiesIn(data, pack, shown[0])[0] });
        }}
      />
      <p class="hint" aria-live="polite">
        {names && text.trim() !== '' && found.length === 0 ? texts.notInPack : texts.cardHint}
      </p>
      {shown.length > 0 && <CardList cards={shown} label={texts.card} isMixed={isMixed} columns={ofPack.length as 1 | 2 | 3} Marks={Marks} />}
      {found.length > MOST_FOUND && <p class="hint">{collection.moreFound(found.length - MOST_FOUND)}</p>}
    </div>
  );
}

function AddMark({ card, name, quality, onAdd }: { card: CardSpan; name: string; quality: Quality; onAdd(card: Drawn): void }) {
  const kind = t.value.collection.kinds[quality];
  return (
    <button
      type="button" class="copy-mark" data-card={card.id} data-kind={quality} title={kind} tabIndex={-1}
      aria-label={t.value.helper.adds(name, kind)} onClick={() => onAdd({ id: card.id, quality })}
    >
      <KindMark kind={quality} isOn />
    </button>
  );
}

function DrawnCards({ drawn, needed, onRemove }: { drawn: Drawn[]; needed: boolean[]; onRemove(at: number): void }) {
  const { names } = useCardNames();
  const { helper: texts, collection, removePacks } = t.value;
  return (
    <ul class="drawn" aria-live="polite">
      {drawn.map(({ id, quality }, i) => (
        <li key={i} class="pack-row">
          <span class="drawn-card">
            <KindMark kind={quality} isOn />
            <CardName id={id} />
            {quality !== 'normal' && <span class="visually-hidden">, {collection.kinds[quality]}</span>}
          </span>
          {needed[i] ? <strong class="drawn-needed">{texts.needed}</strong> : <span />}
          <Button class="remove-packs" aria-label={removePacks(names?.[id] ?? '…')} onClick={() => onRemove(i)}><Icon name="cross" /></Button>
        </li>
      ))}
    </ul>
  );
}

/** The site counts the packs that the player records, but it does not know what was before. */
function Timer({ data, pack }: { data: Data; pack: Pack }) {
  const timer = sinceLegendary(data, settings.value.collection, pack);
  if (!timer) return null;
  const { helper: texts } = t.value;
  return (
    <div class="record-timer">
      <NumberField
        label={texts.sinceLegendary} min={0} max={timer.most} value={timer.count}
        onChange={(count) => edit((collection) => withLegendaryTimer(data, collection, pack, count))}
      />
      <p class="hint">{texts.sinceLegendaryHint}</p>
    </div>
  );
}
