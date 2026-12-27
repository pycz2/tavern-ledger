// Reads the files of `data/`.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Data } from '../../src/model/types.ts';
import type { BuildChanges } from './timeline.ts';

function read(dir: string, name: string) {
  return JSON.parse(readFileSync(join(dir, name), 'utf8'));
}

export function loadData(dir: string): Data {
  return {
    ...loadWritten(dir),
    cards: read(dir, 'cards.json'),
    core: read(dir, 'core.json'),
    signature: read(dir, 'signature.json'),
  };
}

/** What people write. The daily check for new cards proposes some of it too. */
export type Written = Pick<Data, 'versions' | 'sets' | 'rules' | 'packs' | 'prices'>;

/** The files that people write. The other files are built from them and from the card data. */
export function loadWritten(dir: string): Written {
  return {
    versions: read(dir, 'timeline.json'),
    sets: read(dir, 'sets.json'),
    rules: read(dir, 'rules.json'),
    packs: read(dir, 'packs.json'),
    prices: read(dir, 'prices.json'),
  };
}

export function loadBuildChanges(dir: string): BuildChanges[] {
  return read(dir, 'builds.json');
}
