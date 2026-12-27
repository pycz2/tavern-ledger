// Single cards, each with its buttons. What the buttons do is up to the window: it gives one component for each card.

import { useComputed } from '@preact/signals';
import type { ComponentType, TargetedFocusEvent, TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

import { formatNumber, gameNames, listOf, t } from '../../i18n/index.ts';
import { playset } from '../../model/buildRequest.ts';
import type { Kind } from '../../model/collection.ts';
import type { CardSpan } from '../../model/types.ts';
import { CardName } from '../CardName.tsx';
import { useCardNames } from '../cardNames.ts';
import { classes } from '../ui/root.ts';

/** `isMixed` is for cards of several sets, which then say where they are from. */
export function CardList({ cards, label, isMixed = false, columns, Marks, noteOf, onDigit }: {
  cards: CardSpan[];
  label: string;
  isMixed?: boolean;
  /** The most buttons that a card has. */
  columns: 1 | 2 | 3;
  /** The buttons of a card. They have the class `copy-mark` and the attributes `data-card` and `data-kind`. */
  Marks: ComponentType<{ card: CardSpan; name: string }>;
  /** Something more about a card. The row of the card follows the signals in it. */
  noteOf?(card: CardSpan): string | null;
  /** The player pressed a digit on a button. */
  onDigit?(card: number, kind: Kind, digit: number): void;
}) {
  const list = useRef<HTMLUListElement>(null);
  // Hundreds of buttons are one stop for the keyboard, and the arrows go on from there.
  useEffect(() => {
    if (!list.current!.querySelector('button[tabindex="0"]')) list.current!.querySelector('button')!.tabIndex = 0;
  });
  return (
    <ul
      ref={list} class="cards" style={{ '--kinds': columns }} aria-label={label}
      onFocusIn={stopHere} onKeyDown={(event) => moveByKeys(event, onDigit)}
    >
      {cards.map((card) => <CardRow key={card.id} card={card} isMixed={isMixed} Marks={Marks} noteOf={noteOf} />)}
    </ul>
  );
}

function stopHere({ target, currentTarget }: TargetedFocusEvent<HTMLElement>) {
  for (const button of currentTarget.querySelectorAll<HTMLButtonElement>('button[tabindex="0"]')) button.tabIndex = -1;
  (target as HTMLElement).tabIndex = 0;
}

function moveByKeys(event: TargetedKeyboardEvent<HTMLElement>, onDigit?: (card: number, kind: Kind, digit: number) => void) {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const button = event.target as HTMLButtonElement;
  const { card, kind } = button.dataset;
  if (kind && onDigit && /^\d$/.test(event.key)) {
    onDigit(Number(card), kind as Kind, Number(event.key));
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

function CardRow({ card, isMixed, Marks, noteOf }: Pick<Parameters<typeof CardList>[0], 'Marks' | 'noteOf'> & { card: CardSpan; isMixed: boolean }) {
  const { names } = useCardNames();
  const note = useComputed(() => noteOf?.(card) ?? null).value;
  const { sets, classes: classNames } = gameNames.value;
  const about = card.classes.map((name) => classNames[name]);
  if (isMixed) about.unshift(sets[card.set].short);
  if (note !== null) about.push(note);
  return (
    <li class="card-row">
      <div>
        <CardName id={card.id} tabIndex={-1} />
        <span class="hint">{listOf(about)}</span>
      </div>
      <Marks card={card} name={names?.[card.id] ?? '…'} />
    </li>
  );
}

/** A button with a small card for each copy that a deck can have. A click adds one, and after the last it starts from none. */
export function CopyMark({ card, kind, count, title, label, onChange }: {
  card: CardSpan;
  kind: Exclude<Kind, 'diamond'>;
  count: number;
  title?: string;
  /** Without the number. */
  label: string;
  onChange(next: number): void;
}) {
  const most = playset(card);
  return (
    <button
      type="button" class={classes('copy-mark', count > 0 && 'is-on')} data-card={card.id} data-kind={kind} title={title} tabIndex={-1}
      aria-label={`${label}: ${formatNumber(count)} ${t.value.collection.of(formatNumber(most))}`}
      onClick={() => onChange(count >= most ? 0 : count + 1)}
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
