// The collection of the player on this page and in the browser. No other place ever gets it.

import { batch, signal } from '@preact/signals';

import type { Collection, Settings } from '../../model/buildRequest.ts';
import {
  type Address, collectionAddress, isEmpty, NO_COLLECTION, pageAddress, readCollection, understand, writeCollection,
} from '../../model/collection.ts';
import { type Drawn, withPack } from '../../model/packRecord.ts';
import type { Data, Pack } from '../../model/types.ts';
import { settings, update } from './settings.ts';

const KEY = 'tavern-ledger.collection';
const LINK_KEY = 'tavern-ledger.collection-link';

/** No collection is larger. The browser would need very long for a film that somebody drops by mistake. */
const MOST_BYTES = 10_000_000;

/** What happened to the collection. `ignored` is as in `readCollection`, and `cards` says which cards were marked. */
export type News =
  | { kind: 'loaded'; ignored: number }
  | { kind: 'all' | 'none'; cards: string }
  /** `pack` is the name of the opened pack, and `copies` says how many cards of it the goal needed. */
  | { kind: 'recorded'; pack: string; copies: number }
  | { kind: 'cleared' | 'saved' | 'back' | 'nothing-inside' | 'other-tab' }
  | { kind: 'link' | 'no-number' | 'closed' | 'unreadable' | 'paste-refused' };

export const news = signal<News | null>(null);

/** Whether the browser keeps the collection for the next visit. */
export const isKept = signal(true);

/** The collection before the last large change, undefined if there is nothing to take back. */
export const before = signal<Collection | null | undefined>(undefined);

/** Where HSReplay keeps the collection. With it the next update is only: open, copy, paste. */
export const address = signal<Address | null>(null);

/** The link that went away with the last large change. */
let addressBefore: Address | null = null;

/** The pack that the player had and has recorded with the last change, by `Pack.id`. */
let openedOwn: string | null = null;

/** The stored text that the page knows. */
let known: string | null = null;

/** The collection of the last visit. The page calls it once. */
export function openCollection(): Collection | null {
  try {
    known = localStorage.getItem(KEY);
    address.value = collectionAddress(localStorage.getItem(LINK_KEY) ?? '');
    // A browser that keeps nothing often says so only here. The player should know it before the work begins.
    localStorage.setItem(`${KEY}.test`, '');
    localStorage.removeItem(`${KEY}.test`);
  } catch {
    isKept.value = false;
  }
  addEventListener('storage', ({ key, newValue }) => {
    if (key === LINK_KEY || key === null) address.value = collectionAddress(newValue ?? '');
    // Without a key everything is gone.
    if (key === KEY || key === null) follow();
  });
  // Meanwhile another tab could change it, and a page that sleeps hears nothing.
  addEventListener('pageshow', ({ persisted }) => persisted && follow());
  return parse(known);
}

function parse(text: string | null): Collection | null {
  const file = text === null ? 'not-a-collection' : readCollection(text);
  return file === 'not-a-collection' || isEmpty(file.collection) ? null : file.collection;
}

/**
 * Takes the collection of another tab if it is newer. Every change is stored at once, so nothing gets lost: the other
 * tab had all changes of this one. True if there was something new.
 */
function follow(): boolean {
  if (!isKept.value) return false;
  let text: string | null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    return false;
  }
  if (text === known) return false;
  known = text;
  batch(() => {
    update({ collection: parse(text) });
    before.value = undefined;
    news.value = { kind: 'other-tab' };
  });
  return true;
}

/** A small change, for example one card. */
export function edit(change: (collection: Collection) => Collection) {
  const isNew = follow();
  batch(() => {
    set(change(settings.value.collection ?? NO_COLLECTION));
    before.value = undefined;
    if (!isNew) news.value = null;
  });
}

/** A change of many cards, which the player can take back until the next change. */
export function editMany(change: (collection: Collection) => Collection, what: News) {
  follow();
  batch(() => {
    before.value = settings.value.collection;
    addressBefore = null;
    openedOwn = null;
    set(change(settings.value.collection ?? NO_COLLECTION));
    news.value = what;
  });
}

export function takeBack() {
  batch(() => {
    set(before.value ?? NO_COLLECTION);
    before.value = undefined;
    if (addressBefore) remember(addressBefore);
    if (openedOwn) update({ extraPacks: withExtra(openedOwn, 1) });
    news.value = { kind: 'back' };
  });
}

/** The cards of an opened pack go to the collection. If the player had such packs, there is one less of them. */
export function recordPack(data: Data, pack: Pack, drawn: Drawn[], what: Omit<Extract<News, { kind: 'recorded' }>, 'kind'>) {
  batch(() => {
    editMany((collection) => withPack(data, collection, pack, drawn), { kind: 'recorded', ...what });
    if (!settings.value.extraPacks.some(({ id }) => id === pack.id)) return;
    update({ extraPacks: withExtra(pack.id, -1) });
    openedOwn = pack.id;
  });
}

/** The packs of the player with one more or one less of a kind. */
function withExtra(id: string, change: 1 | -1): Settings['extraPacks'] {
  const { extraPacks } = settings.value;
  const packs = extraPacks.some((pack) => pack.id === id) ? extraPacks : [...extraPacks, { id, count: 0 }];
  return packs.map((pack) => (pack.id === id ? { id, count: pack.count + change } : pack)).filter(({ count }) => count > 0);
}

export function clear() {
  batch(() => {
    const link = address.value;
    editMany(() => NO_COLLECTION, { kind: 'cleared' });
    remember(null);
    addressBefore = link;
  });
}

/**
 * A link to the collection or the collection itself, pasted or from a file. Without anything to read in it, the present
 * collection stays. The answer says what it was.
 */
export function receive(text: string): News['kind'] {
  const content = text.length > MOST_BYTES ? { kind: 'unreadable' as const } : understand(text);
  if (content.kind === 'link') {
    remember(content.address);
    addressBefore = null;
    news.value = { kind: 'link' };
  } else if (content.kind !== 'collection') news.value = { kind: content.kind };
  else if (isEmpty(content.collection)) news.value = { kind: 'nothing-inside' };
  else editMany(() => content.collection, { kind: 'loaded', ignored: content.ignored });
  return news.value!.kind;
}

export async function loadFile(file: Blob): Promise<News['kind']> {
  return receive(file.size > MOST_BYTES ? '' : await file.text().catch(() => ''));
}

/** The link stays in this browser: it leads to the account of the player. */
export function remember(next: Address | null) {
  address.value = next;
  try {
    if (next) localStorage.setItem(LINK_KEY, pageAddress(next));
    else localStorage.removeItem(LINK_KEY);
  } catch {
    isKept.value = false;
  }
}

export function saveFile() {
  const text = writeCollection(settings.value.collection ?? NO_COLLECTION);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = 'hearthstone-collection.json';
  link.click();
  // The browser needs the address until the download begins.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  news.value = { kind: 'saved' };
}

function set(next: Collection) {
  const collection = isEmpty(next) ? null : next;
  update({ collection });
  const text = collection && writeCollection(collection);
  try {
    if (text === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, text);
    known = text;
    isKept.value = true;
  } catch {
    // The collection lasts until the page is closed, and the page says so.
    isKept.value = false;
  }
}
