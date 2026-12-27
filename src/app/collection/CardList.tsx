// Single cards with a button for each kind of copy. A click adds a copy, and after the last one it starts from none.

import { useComputed } from '@preact/signals';
import type { TargetedFocusEvent, TargetedKeyboardEvent } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';

import { formatNumber, gameNames, listOf, t } from '../../i18n/index.ts';
import { type Collection, playset } from '../../model/buildRequest.ts';
import { type Kind, withCount } from '../../model/collection.ts';
import type { CardSpan, Data } from '../../model/types.ts';
import { CardName } from '../CardName.tsx';
import { useCardNames } from '../cardNames.ts';
import { edit, editMany } from '../state/collection.ts';
import { settings } from '../state/settings.ts';
import { classes } from '../ui/root.ts';

/** `isMixed` is for cards of several sets, which then say where they are from. */
export function CardList({ data, cards, label, isMixed = false }: {
  data: Data;
  cards: CardSpan[];
  label: string;
  isMixed?: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const signatures = useMemo(() => new Set(data.signature.map(({ id }) => id)), [data]);
  // Most lists have no such cards, and the names need the room.
  const hasSignatures = useComputed(() => cards.some(({ id }) => signatures.has(id) || settings.value.collection?.cards[id]?.[3])).value;
  // Hundreds of buttons are one stop for the keyboard, and the arrows go on from there.
  useEffect(() => {
    if (!list.current!.querySelector('button[tabindex="0"]')) list.current!.querySelector('button')!.tabIndex = 0;
  });
  return (
    <ul ref={list} class={classes('cards', hasSignatures && 'has-signatures')} aria-label={label} onFocusIn={stopHere} onKeyDown={moveByKeys}>
      {cards.map((card) => <CardRow key={card.id} card={card} hasSignature={signatures.has(card.id)} isMixed={isMixed} />)}
    </ul>
  );
}

function stopHere({ target, currentTarget }: TargetedFocusEvent<HTMLElement>) {
  for (const button of currentTarget.querySelectorAll<HTMLButtonElement>('button[tabindex="0"]')) button.tabIndex = -1;
  (target as HTMLElement).tabIndex = 0;
}

function moveByKeys(event: TargetedKeyboardEvent<HTMLElement>) {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const button = event.target as HTMLButtonElement;
  const { card, kind } = button.dataset;
  if (kind && /^\d$/.test(event.key)) {
    edit((collection) => withCount(collection, Number(card), kind as Kind, Number(event.key)));
    return;
  }
  const buttons = [...event.currentTarget.querySelectorAll('button')];
  const isRtl = getComputedStyle(button).direction === 'rtl';
  const { left, right, top } = button.getBoundingClientRect();
  /** The same button of another card in the same column. Names have different widths, but one edge. */
  const isAbove = (other: Element) => {
    const box = other.getBoundingClientRect();
    return Math.abs(isRtl ? box.right - right : box.left - left) < 1;
  };
  const at = buttons.indexOf(button);
  const topOf = (other: Element) => other.getBoundingClientRect().top;
  const steps: Record<string, () => HTMLElement | undefined> = {
    ArrowDown: () => buttons.slice(at + 1).find((other) => isAbove(other) && topOf(other) > top),
    ArrowUp: () => buttons.slice(0, at).findLast((other) => isAbove(other) && topOf(other) < top),
    [isRtl ? 'ArrowRight' : 'ArrowLeft']: () => buttons[at - 1],
    [isRtl ? 'ArrowLeft' : 'ArrowRight']: () => buttons[at + 1],
  };
  if (!steps[event.key]) return;
  event.preventDefault();
  steps[event.key]()?.focus();
}

function CardRow({ card, hasSignature, isMixed }: { card: CardSpan; hasSignature: boolean; isMixed: boolean }) {
  const { names } = useCardNames();
  // Each row follows only its own card.
  const counts = useComputed(() => settings.value.collection?.cards[card.id]).value;
  const [normal, golden, diamond, signature] = counts ?? [0, 0, 0, 0];
  const { sets, classes: classNames } = gameNames.value;
  const { kinds } = t.value.collection;
  const about = card.classes.map((name) => classNames[name]);
  if (isMixed) about.unshift(sets[card.set].short);
  if (diamond > 0) about.push(`${kinds.diamond}${t.value.colon}${formatNumber(diamond)}`);
  const name = names?.[card.id] ?? '…';
  return (
    <li class="card-row">
      <div>
        <CardName id={card.id} tabIndex={-1} />
        <span class="hint">{listOf(about)}</span>
      </div>
      {/* The normal copies of a few cards are gifts for everybody. */}
      {card.gift === 'normal' ? <span /> : <Mark card={card} name={name} kind="normal" count={normal} />}
      <Mark card={card} name={name} kind="golden" count={golden} />
      {hasSignature || signature > 0 ? <Mark card={card} name={name} kind="signature" count={signature} /> : null}
    </li>
  );
}

function Mark({ card, name, kind, count }: { card: CardSpan; name: string; kind: Exclude<Kind, 'diamond'>; count: number }) {
  const { kinds, of } = t.value.collection;
  const most = playset(card);
  const next = count >= most ? 0 : count + 1;
  const change = () => {
    const mark = (collection: Collection) => withCount(collection, card.id, kind, next);
    // More copies than a deck holds come from a file, and clicks cannot bring them back.
    if (count > most) editMany(mark, { kind: 'none', cards: name });
    else edit(mark);
  };
  return (
    <button
      type="button" class={classes('copy-mark', count > 0 && 'is-on')} data-card={card.id} data-kind={kind} title={kinds[kind]} tabIndex={-1}
      aria-label={`${name}, ${kinds[kind]}: ${formatNumber(count)} ${of(formatNumber(most))}`}
      onClick={change}
    >
      {count > most
        ? <><KindMark kind={kind} isOn /><span>{formatNumber(count)}</span></>
        : Array.from({ length: most }, (_, i) => <KindMark key={i} kind={kind} isOn={i < count} />)}
    </button>
  );
}

/** A small card. The kinds differ in what is drawn on it, a copy that is there is filled. */
export function KindMark({ kind, isOn = false }: { kind: Exclude<Kind, 'diamond'>; isOn?: boolean }) {
  return (
    <svg viewBox="0 0 14 20" class={classes('kind-mark', `is-${kind}`, isOn && 'is-on')} aria-hidden="true">
      <rect x="1" y="1" width="12" height="18" rx="2.5" />
      {kind === 'golden' && <path d="m7 4.8 1.6 3.5 3.6 1.7-3.6 1.7L7 15.2l-1.6-3.5L1.8 10l3.6-1.7Z" />}
      {kind === 'signature' && <path d="M3.4 13.2c1.4-6.6 4.2-7.8 4-4.6-.2 2.6-2.4 4.6-1.4 5 1 .3 1.6-2 2.6-1.900.6.1.4 1.400 2 1" />}
    </svg>
  );
}
