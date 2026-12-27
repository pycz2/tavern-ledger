// Reads the files of `data/`.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Data } from '../../src/model/types.ts';
import type { BuildChanges } from './timeline.ts';

function read(dir: string, name: string) {
  return JSON.parse(readFileSync(join(dir, name), 'utf8'));
}

export function loadData(dir: string): Data {
  return { ...loadTimeline(dir), cards: read(dir, 'cards.json') };
}

/** The files that people write, without `cards.json`, which is built from them. */
export function loadTimeline(dir: string): Pick<Data, 'versions' | 'sets'> {
  return { versions: read(dir, 'timeline.json'), sets: read(dir, 'sets.json') };
}

export function loadBuildChanges(dir: string): BuildChanges[] {
  return read(dir, 'builds.json');
}
