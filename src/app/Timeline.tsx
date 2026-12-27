// The calendar of brass on the counter: the chosen version in its window, and under it a rail with a mark for each one.

import { useComputed } from '@preact/signals';
import type { ComponentChildren, TargetedPointerEvent } from 'preact';
import { useId, useLayoutEffect, useMemo, useRef } from 'preact/hooks';

import { formatDate, formatMonth, gameNames, t } from '../i18n/index.ts';
import type { Data } from '../model/types.ts';
import { settings, update } from './state/settings.ts';
import { type TimelineItem, timelineItems } from './timelineItems.ts';
import { Icon } from './ui/Icon.tsx';
import { classes } from './ui/root.ts';

/** A hand that moves the mouse less than this many pixels wants to click. */
const LEAST_DRAG = 4;

type Years = ReturnType<typeof timelineItems>;

const nameOf = ({ title, date }: TimelineItem) => `${title}, ${formatDate(date)}`;

/** It has the word that stands on the mark, so that a voice can choose it too. */
const markName = ({ title, date }: TimelineItem) => `${title}, ${formatMonth(date)} ${date.slice(0, 4)}`;

export function Timeline({ data }: { data: Data }) {
  const names = gameNames.value;
  const texts = t.value;
  const years = useMemo(() => timelineItems(data, names, texts), [data, names, texts]);
  const version = useComputed(() => settings.value.version).value;
  const items = years.flatMap(({ items }) => items);
  const position = items.findIndex(({ id }) => id === version);

  const choose = (position: number) => {
    const item = items[Math.min(Math.max(position, 0), items.length - 1)];
    if (item.id !== version) update({ version: item.id });
  };
  return (
    <div class="timeline">
      <div class="timeline-top">
        <Step kind="earlier" isLast={position === 0} onClick={() => choose(position - 1)}>{texts.earlier}</Step>
        <Window years={years} chosen={items[position]} />
        <Step kind="later" isLast={position === items.length - 1} onClick={() => choose(position + 1)}>{texts.later}</Step>
      </div>
      <Rail
        years={years} chosen={version}
        onKey={(key) => {
          // The earlier versions stand where a line of text begins.
          const forward = document.documentElement.dir === 'rtl' ? -1 : 1;
          const next = {
            ArrowLeft: position - forward, ArrowRight: position + forward, Home: 0, End: items.length - 1,
          }[key];
          if (next !== undefined) choose(next);
          return next !== undefined;
        }}
      />
    </div>
  );
}

/** The same thing before the data are there. */
export function EmptyTimeline() {
  return (
    <div class="timeline" aria-hidden="true">
      <div class="timeline-top"><span class="timeline-step" /><div class="timeline-window" /><span class="timeline-step" /></div>
      <div class="rail" />
    </div>
  );
}

/** At the end of the time it does nothing, but the keyboard stays on it. */
function Step({ kind, isLast, onClick, children }: {
  kind: 'earlier' | 'later';
  isLast: boolean;
  onClick(): void;
  children: ComponentChildren;
}) {
  return (
    <button type="button" class={`timeline-step is-${kind}`} aria-disabled={isLast || undefined} onClick={onClick}>
      <Icon name="caret" /><span>{children}</span>
    </button>
  );
}

/** The date and the name of the version. They are the face of a list with all versions. */
function Window({ years, chosen }: { years: Years; chosen: TimelineItem }) {
  const id = useId();
  return (
    <div class="timeline-window">
      <div class="timeline-choice">
        <select
          class="cover" aria-label={t.value.version} aria-describedby={id} value={chosen.id}
          onChange={({ currentTarget }) => update({ version: currentTarget.value })}
        >
          {years.toReversed().map(({ year, items }) => (
            <optgroup key={year} label={String(year)}>
              {items.toReversed().map((item) => <option key={item.id} value={item.id}>{nameOf(item)}</option>)}
            </optgroup>
          ))}
        </select>
        <span class="timeline-date" aria-hidden="true">{formatDate(chosen.date)}</span>
        <strong class="timeline-name" aria-hidden="true">{chosen.title}</strong>
        <Icon name="caret" />
      </div>
      <p id={id} class="timeline-detail">{chosen.detail}</p>
    </div>
  );
}

function Rail({ years, chosen, onKey }: {
  years: Years;
  chosen: string;
  /** Tells whether the key means something here. */
  onKey(key: string): boolean;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const drag = useDrag();

  const showChosen = (behavior: ScrollBehavior) => {
    const outer = rail.current!.getBoundingClientRect();
    const mark = chosenMark(rail.current!).getBoundingClientRect();
    rail.current!.scrollBy({ left: mark.left + mark.width / 2 - outer.left - outer.width / 2, behavior });
  };
  useLayoutEffect(() => {
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    showChosen(isCalm ? 'instant' : 'smooth');
    // The arrows move the choice, so the keyboard goes with it.
    if (rail.current!.contains(document.activeElement)) chosenMark(rail.current!).focus({ preventScroll: true });
  }, [chosen]);
  // At the beginning, and when the rail comes back on a phone that was turned.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => showChosen('instant'));
    observer.observe(rail.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div class="rail">
      <div
        ref={rail} class="rail-window" {...drag}
        onKeyDown={(event) => {
          const { altKey, ctrlKey, metaKey, shiftKey } = event;
          if (!altKey && !ctrlKey && !metaKey && !shiftKey && onKey(event.key)) event.preventDefault();
        }}
      >
        <ol class="rail-years" aria-label={t.value.timeline}>
          {years.map(({ year, items }) => (
            <li key={year} class="rail-year">
              <ol class="rail-marks">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button" class={classes('mark', item.hasSet && 'has-set')} aria-label={markName(item)} title={markName(item)}
                      aria-current={item.id === chosen ? 'true' : undefined} tabIndex={item.id === chosen ? 0 : -1}
                      onClick={() => item.id === chosen || update({ version: item.id })}
                    >
                      {formatMonth(item.date)}
                    </button>
                  </li>
                ))}
              </ol>
              <span class="rail-number" aria-hidden="true">{year}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function chosenMark(rail: HTMLElement): HTMLElement {
  return rail.querySelector<HTMLElement>('[aria-current]')!;
}

/** Lets a mouse pull the content of an element, as a finger does. */
function useDrag() {
  const from = useRef<{ x: number; scroll: number } | null>(null);
  const isDragged = useRef(false);
  const stop = () => {
    from.current = null;
  };
  return {
    onPointerDown: ({ currentTarget, pointerType, button, clientX }: TargetedPointerEvent<HTMLElement>) => {
      isDragged.current = false;
      if (pointerType === 'mouse' && button === 0) from.current = { x: clientX, scroll: currentTarget.scrollLeft };
    },
    onPointerMove: ({ currentTarget, pointerId, clientX }: TargetedPointerEvent<HTMLElement>) => {
      if (!from.current) return;
      const way = clientX - from.current.x;
      if (!isDragged.current && Math.abs(way) < LEAST_DRAG) return;
      isDragged.current = true;
      currentTarget.setPointerCapture(pointerId);
      currentTarget.scrollLeft = from.current.scroll - way;
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    // The end of a drag is no click on the mark that happens to be there.
    onClickCapture: (event: MouseEvent) => {
      if (isDragged.current) event.stopPropagation();
      isDragged.current = false;
    },
  };
}
