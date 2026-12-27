// A small chart with one line for each side, a text that follows the pointer, and the same numbers as a table.

import type { ComponentChildren } from 'preact';
import { useId, useRef, useState } from 'preact/hooks';

import { formatNumber, t } from '../i18n/index.ts';
import { ticks } from './scale.ts';
import type { Side } from './sides.ts';
import { Disclosure } from './ui/Disclosure.tsx';
import { useSize } from './ui/useSize.ts';

/** In pixels: one label of the axis, and a half of a letter of it. */
const TICK_WIDTH = 56;
const HALF_LETTER = 4;
/** So many rows of the table lie between its first and its last one. */
const TABLE_ROWS = 6;

export interface Line {
  which: Side['which'];
  /** From left to right. */
  points: [x: number, y: number][];
  /** Whether what is left at the end goes down to 0 at once. */
  drops?: boolean;
}

export function LineChart({ lines, from, to, most, peak, mean, label, text, axis, columns, cells }: {
  /** Empty while the numbers are not there yet. The chart keeps its place. */
  lines: Line[];
  /** The first and the last whole number of the axis. */
  from: number;
  to: number;
  /** What the upper edge means. `peak` is its name and the end of the chart where a line touches it. */
  most: number;
  peak: { text: string; at: 'start' | 'end' };
  /** A level to compare with. */
  mean?: { value: number; text: string };
  /** For who hears the page. */
  label: string;
  /** What the chart says at this place, or in general. */
  text(x: number | null): string;
  /** What the numbers of the axis are, for the table. */
  axis: string;
  columns: ComponentChildren[];
  cells(x: number): string[];
}) {
  const id = useId();
  const plot = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(plot);
  const [pointed, setPointed] = useState<number | null>(null);
  const span = Math.max(to - from, 1);
  const xOf = (x: number) => (x - from) / span * width;
  // A line has a thickness, and half of it must not be cut off.
  const yOf = (y: number) => height - y / most * (height - 2);
  const move = ({ clientX }: PointerEvent) => {
    const { left } = plot.current!.getBoundingClientRect();
    setPointed(Math.min(Math.max(Math.round(from + (clientX - left) / width * span), from), to));
  };
  // New settings can have a shorter axis.
  const place = pointed === null || lines.length === 0 ? null : Math.min(pointed, to);
  const rows = [...new Set([from, ...ticks(from, to, TABLE_ROWS), to])].sort((a, b) => a - b);
  return (
    <div class="line-chart">
      <p class="hint line-chart-text">{text(place)}</p>
      <div
        class="chart" role="img" aria-label={label}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={({ pointerType }) => {
          // After a touch there is nothing to leave, and the text stays to be read.
          if (pointerType !== 'touch') setPointed(null);
        }}
      >
        <div class="line-chart-row">
          <span class={`hint line-chart-peak at-${peak.at}`}>{peak.text}</span>
          {mean && <span class="hint line-chart-mean">{mean.text}</span>}
          <div class="chart-bars" ref={plot}>
            {width > 0 && (
              <svg width={width} height={height} aria-hidden="true">
                {mean && <path class="line-mean" d={`M0 ${yOf(mean.value)}H${width}`} />}
                {lines.map(({ which, points, drops }) => {
                  const path = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${xOf(x)} ${yOf(y)}`).join('');
                  const [lastX] = points.at(-1)!;
                  return (
                    <g key={`${id}-${which}`} class={`of-${which}`}>
                      {lines.length === 1 && (
                        <path class="line-ground" d={`${path}V${height}H${xOf(points[0][0])}Z`} />
                      )}
                      <path class="line" d={path} />
                      {drops && <path class="line line-drop" d={`M${xOf(lastX) - 1} ${yOf(points.at(-1)![1])}V${height}`} />}
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </div>
        <div class="chart-axis">
          {width > 0 && ticks(from, to, Math.floor(width / TICK_WIDTH))
            .map((x) => ({ at: xOf(x), text: formatNumber(x) }))
            // A label at the very end would not fit on the page.
            .filter(({ at, text }) => at >= text.length * HALF_LETTER / 2 && at <= width - text.length * HALF_LETTER / 2)
            .map(({ at, text }) => <span key={text} class="hint" style={{ insetInlineStart: `${at}px` }}>{text}</span>)}
        </div>
        {place !== null && <div class="chart-pointer" style={{ insetInlineStart: `${xOf(place)}px` }} />}
      </div>
      <Disclosure summary={t.value.chart.table}>
        <table class="ledger">
          <thead>
            <tr><th scope="col">{axis}</th>{columns.map((name, i) => <th key={i} scope="col">{name}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x}>
                <th scope="row">{formatNumber(x)}</th>
                {cells(x).map((cell, i) => <td key={i}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </Disclosure>
    </div>
  );
}
