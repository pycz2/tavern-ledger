// How many packs the players need: a chart with one row for each side, and the probability that the answer has.

import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';

import { formatNumber, formatPercent, t } from '../i18n/index.ts';
import { sortedPacks } from '../model/summary.ts';
import type { Data } from '../model/types.ts';
import { SideName } from './Answer.tsx';
import { chartBins, packsFor, shareWithin, ticks } from './scale.ts';
import { type AnsweredSide, answeredSides, sidesOf } from './sides.ts';
import { LEAST_CONFIDENCE, MOST_CONFIDENCE } from './state/link.ts';
import { confidence, stale } from './state/settings.ts';
import { Disclosure } from './ui/Disclosure.tsx';
import { classes } from './ui/root.ts';
import { Section } from './ui/Section.tsx';
import { Slider } from './ui/Slider.tsx';

/** In pixels. A column takes a place between these two, its gap included. */
const LEAST_SLOT = 8;
const MOST_SLOT = 24;
const GAP = 2;
const ROUNDING = 4;
/** One label of the axis takes so much, and one letter of it so much. */
const TICK_WIDTH = 72;
const DIGIT_WIDTH = 8;
/** The name of a side takes so much, the knob beside it included. */
const NAME_WIDTH = 108;
/** A finger this near to the mark takes hold of it. */
const REACH = 22;

/** The rows of the table, in percent. */
const TABLE = [50, 75, 90, 95, 99];

export function Distribution({ data }: { data: Data }) {
  const sides = answeredSides(data);
  // Where every trial needs the same number, luck and the probability change nothing.
  if (sides.every(({ state }) => sortedPacks(state.batches)[0] === sortedPacks(state.batches).at(-1))) return null;
  const { chart } = t.value;
  const isNamed = sidesOf(data).length > 1;
  return (
    <Section title={chart.title} class="distribution" aria-busy={stale.value}>
      <Chart sides={sides} isNamed={isNamed} />
      <Slider
        label={chart.probability} min={LEAST_CONFIDENCE} max={MOST_CONFIDENCE} value={confidence.value}
        valueText={formatPercent(confidence.value)}
        onChange={(percent) => {
          confidence.value = percent;
        }}
      />
      <Disclosure summary={chart.table}>
        <table class="ledger">
          <thead>
            <tr>
              <th scope="col">{chart.probability}</th>
              {sides.map((side) => <th key={side.which} scope="col"><SideName side={side} /></th>)}
            </tr>
          </thead>
          <tbody>
            {TABLE.map((percent) => (
              <tr key={percent}>
                <th scope="row">{formatPercent(percent)}</th>
                {sides.map(({ which, state }) => (
                  <td key={which}>{t.value.packs(packsFor(sortedPacks(state.batches), percent / 100))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Disclosure>
    </Section>
  );
}

function Chart({ sides, isNamed }: { sides: AnsweredSide[]; isNamed: boolean }) {
  const { chart, packs: packsText } = t.value;
  const bars = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = bars.current!;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const series = sides.map(({ state }) => sortedPacks(state.batches));
  const { from, step, rows } = useMemo(
    () => chartBins(series, Math.floor(width / MOST_SLOT), Math.floor(width / LEAST_SLOT)), [...series, width]);
  const end = from + rows[0].length * step;
  const scale = width / (end - from);
  // A number of packs takes the place from itself to the next one.
  const middleOf = (packs: number) => (packs + 0.5 - from) * scale;
  const endOf = (packs: number) => (packs + 1 - from) * scale;

  /** The packs under the pointer. */
  const [pointed, setPointed] = useState<number | null>(null);
  /** The trials of the row whose mark the player holds. */
  const held = useRef<number[] | null>(null);
  const packsAt = ({ clientX }: PointerEvent) => {
    const x = clientX - bars.current!.getBoundingClientRect().left;
    return Math.min(Math.max(Math.floor(from + x / scale), from), end - 1);
  };
  const move = (event: PointerEvent) => {
    const packs = packsAt(event);
    setPointed(packs);
    if (!held.current) return;
    const percent = Math.round(100 * shareWithin(held.current, packs));
    confidence.value = Math.min(Math.max(percent, LEAST_CONFIDENCE), MOST_CONFIDENCE);
  };
  const release = () => {
    held.current = null;
  };

  const shares = pointed === null ? [] : series.map((sorted) => formatPercent(roundedShare(shareWithin(sorted, pointed))));
  const text = pointed === null ? chart.explanation : shares.length === 1
    ? chart.within(packsText(pointed), shares[0])
    : chart.withinBoth(packsText(pointed), shares[0], shares[1]);
  return (
    <>
      <p class="hint chart-text">{text}</p>
      <div
        class={classes('chart', sides.length === 1 && 'is-single')} role="img" aria-label={chart.label}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={({ pointerType }) => {
          // After a touch there is nothing to leave, and the text stays to be read.
          if (pointerType !== 'touch') setPointed(null);
        }}
      >
        {sides.map((side, i) => {
          const packs = packsFor(series[i], confidence.value / 100);
          const take = (event: PointerEvent & { currentTarget: HTMLElement }) => {
            const { left } = bars.current!.getBoundingClientRect();
            if (Math.abs(event.clientX - left - endOf(packs)) <= REACH) {
              held.current = series[i];
              event.currentTarget.setPointerCapture(event.pointerId);
              // Otherwise the browser would begin to select text.
              event.preventDefault();
            }
            move(event);
          };
          return (
            <div
              key={side.which} class={classes(`chart-row of-${side.which}`, endOf(packs) < NAME_WIDTH && 'is-early')}
              onPointerDown={take}
            >
              {isNamed && <SideName side={side} />}
              <div class="chart-bars" ref={i === 0 ? bars : undefined}>
                {width > 0 && <Columns shares={rows[i]} width={width} height={height} filledTo={endOf(packs)} />}
              </div>
              {width > 0 && (
                <div
                  class={classes('chart-mark', endOf(packs) > width - TICK_WIDTH && 'is-late')}
                  style={{ insetInlineStart: `${endOf(packs)}px` }}
                >
                  <span class="chart-knob" />
                  <span class="chart-number">{formatNumber(packs)}</span>
                </div>
              )}
            </div>
          );
        })}
        <div class="chart-axis">
          {ticks(from, end - 1, Math.floor(width / TICK_WIDTH))
            .map((packs) => ({ x: middleOf(packs), text: formatNumber(packs) }))
            // A label at the very end would not fit on the page.
            .filter(({ x, text }) => x >= text.length * DIGIT_WIDTH / 4 && x <= width - text.length * DIGIT_WIDTH / 4)
            .map(({ x, text }) => <span key={text} class="hint" style={{ insetInlineStart: `${x}px` }}>{text}</span>)}
        </div>
        {pointed !== null && <div class="chart-pointer" style={{ insetInlineStart: `${middleOf(pointed)}px` }} />}
      </div>
    </>
  );
}

/** Columns with a round top, full up to a place and empty after it. */
function Columns({ shares, width, height, filledTo }: { shares: number[]; width: number; height: number; filledTo: number }) {
  const id = useId();
  const [full, outline] = useMemo(
    () => [columns(shares, width, height, 0), columns(shares, width, height, 0.75)], [shares, width, height]);
  return (
    <svg width={width} height={height} aria-hidden="true">
      <clipPath id={`${id}-full`}><rect width={filledTo} height={height} /></clipPath>
      <clipPath id={`${id}-empty`}><rect x={filledTo} width={Math.max(width - filledTo, 0)} height={height} /></clipPath>
      <path d={full} class="column-full" clip-path={`url(#${id}-full)`} />
      <path d={outline} class="column-empty" clip-path={`url(#${id}-empty)`} />
    </svg>
  );
}

/** `inset` keeps a drawn edge inside the column. */
function columns(shares: number[], width: number, height: number, inset: number): string {
  const slot = width / shares.length;
  // Each row has its own height: one side can be much more even than the other, and its columns would vanish.
  const most = Math.max(...shares);
  return shares.map((share, i) => {
    if (share === 0) return '';
    const [left, right] = [i * slot + GAP / 2 + inset, (i + 1) * slot - GAP / 2 - inset];
    // The rarest numbers are there too.
    const top = height - Math.max(share / most * height, 2) + inset;
    const round = Math.min(ROUNDING, (right - left) / 2, height - top);
    return `M${left} ${height}V${top + round}Q${left} ${top} ${left + round} ${top}H${right - round}`
      + `Q${right} ${top} ${right} ${top + round}V${height}`;
  }).join('');
}

/** In percent. Only nobody is 0%, and only everybody is 100%. */
function roundedShare(share: number): number {
  if (share === 0 || share === 1) return 100 * share;
  return Math.min(Math.max(Math.round(100 * share), 1), 99);
}
