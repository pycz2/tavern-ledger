// The name of a card. The card itself comes beside it for a mouse, a keyboard or a finger that stays on the name.

import type { TargetedPointerEvent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { pictureOf, useCardNames } from './cardNames.ts';
import { locale } from './state/preferences.ts';

/** In milliseconds. A mouse that only passes by opens nothing. */
const HOVER_TIME = 250;
const HOLD_TIME = 400;
/** The picture stays so long after the mouse has left, so the mouse can get to it. */
const LEAVE_TIME = 200;

/** As the pictures are drawn. */
const WIDTH = 256;
const HEIGHT = 388;
const SPACE = 8;

/** `tabIndex` is for a list that the arrows of the keyboard go through. */
export function CardName({ id, tabIndex }: { id: number; tabIndex?: number }) {
  const { names } = useCardNames();
  const button = useRef<HTMLButtonElement>(null);
  const [isShown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const soon = (next: boolean, time: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(next), time);
  };
  const atOnce = (next: boolean) => {
    clearTimeout(timer.current);
    setShown(next);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!isShown) return;
    const away = ({ target }: Event) => button.current?.contains(target as Node) || atOnce(false);
    const hide = () => atOnce(false);
    addEventListener('pointerdown', away, true);
    addEventListener('scroll', hide, true);
    return () => {
      removeEventListener('pointerdown', away, true);
      removeEventListener('scroll', hide, true);
    };
  }, [isShown]);

  const isMouse = ({ pointerType }: TargetedPointerEvent<HTMLElement>) => pointerType === 'mouse';
  return (
    <span
      class="card-name"
      onPointerEnter={(event) => isMouse(event) && soon(true, HOVER_TIME)}
      onPointerLeave={(event) => (isMouse(event) ? soon(false, LEAVE_TIME) : clearTimeout(timer.current))}
      onPointerDown={(event) => isMouse(event) || soon(true, HOLD_TIME)}
      onPointerCancel={() => clearTimeout(timer.current)}
    >
      <button
        ref={button} type="button" tabIndex={tabIndex}
        // Only the keyboard: a click gives the focus too, and the click itself decides then.
        onFocus={({ currentTarget }) => currentTarget.matches(':focus-visible') && atOnce(true)}
        onBlur={() => atOnce(false)}
        onClick={() => atOnce(true)}
        onContextMenu={(event) => isShown && event.preventDefault()}
      >
        <bdi>{names?.[id] ?? '…'}</bdi>
      </button>
      {isShown && <Picture id={id} beside={button.current!} onEscape={() => atOnce(false)} />}
    </span>
  );
}

/**
 * Nothing at all if there is no picture: the name says enough. The site with the pictures gives none to a page that does
 * not say where it is, so it learns the address of this site, but nothing of what the player chose.
 */
function Picture({ id, beside, onEscape }: { id: number; beside: HTMLElement; onEscape(): void }) {
  const box = useRef<HTMLSpanElement>(null);
  const language = locale.value;
  const [address, setAddress] = useState<string | null>(null);
  const [isLoaded, setLoaded] = useState(false);
  useEffect(() => {
    let isWanted = true;
    pictureOf(id, language).then((next) => isWanted && setAddress(next), () => {});
    return () => {
      isWanted = false;
    };
  }, [id, language]);
  useLayoutEffect(() => {
    if (!isLoaded) return;
    // Over everything, a window too.
    box.current!.showPopover?.();
    // After Escape nothing else happens: the window under the picture must stay open.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    };
    addEventListener('keydown', escape, true);
    return () => removeEventListener('keydown', escape, true);
  }, [isLoaded]);
  if (address === null) return null;
  return (
    <span ref={box} class="card-picture" popover="manual" style={isLoaded ? placeBeside(beside) : undefined}>
      <img
        src={address} width={WIDTH} height={HEIGHT} alt="" referrerpolicy="strict-origin"
        onLoad={() => setLoaded(true)} onError={() => setAddress(null)}
      />
    </span>
  );
}

/** Beside the row of the card, so that the row stays in sight. On a phone there is only room over or under it. */
function placeBeside(name: HTMLElement): { left: string; top: string } {
  const row = (name.closest('li') ?? name).getBoundingClientRect();
  const { left: start, right: end } = name.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const inside = (at: number, size: number, room: number) => Math.max(SPACE, Math.min(at, room - size - SPACE));
  const middle = inside((row.top + row.bottom - HEIGHT) / 2, HEIGHT, clientHeight);
  const place = (left: number, top: number) => ({ left: `${left}px`, top: `${top}px` });
  if (row.right + WIDTH + 2 * SPACE <= clientWidth) return place(row.right + SPACE, middle);
  if (row.left - WIDTH - 2 * SPACE >= 0) return place(row.left - WIDTH - SPACE, middle);
  const isUnder = clientHeight - row.bottom > row.top;
  return place(inside((start + end - WIDTH) / 2, WIDTH, clientWidth), isUnder ? row.bottom + SPACE : row.top - HEIGHT - SPACE);
}
