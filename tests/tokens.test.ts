// The colours of `tokens.css`: what stands on a page can be read on it, by day and in the evening.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../src/app/styles/tokens.css', import.meta.url), 'utf8');

/** Both values of every colour that is written as `light-dark(#…, #…)`. */
const colours = new Map([...css.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)]
  .map(([, name, day, evening]) => [name, { day, evening }]));

/** The formulas of WCAG 2. */
function luminance(colour: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/** Texts need 4.5, large figures, marks and controls 3. */
const PAIRS: [colour: string, grounds: string[], least: number][] = [
  ['ink', ['page', 'page-raised', 'wood'], 4.5],
  ['ink-soft', ['page', 'page-raised'], 4.5],
  // The words on the brass button.
  ['page', ['brass'], 4.5],
  ['then', ['page', 'page-raised'], 3],
  ['now', ['page', 'page-raised'], 3],
  ['brass', ['page', 'page-raised'], 3],
  ['wax', ['page', 'page-raised'], 3],
  ['engraved', ['brass-lit', 'brass-body', 'brass-shaded'], 4.5],
  ['on-lit', ['lit'], 4.5],
];

test('colours_can_be_read', () => {
  for (const [colour, grounds, least] of PAIRS) {
    for (const ground of grounds) {
      for (const time of ['day', 'evening'] as const) {
        const found = contrast(colours.get(colour)![time], colours.get(ground)![time]);
        assert.ok(found >= least, `${colour} on ${ground}, ${time}: ${found.toFixed(2)}`);
      }
    }
  }
});
