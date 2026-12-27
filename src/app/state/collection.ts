// The collection of the player on this page and in the browser. No other place ever gets it.

import { batch, signal } from '@preact/signals';

import type { Collection } from '../../model/buildRequest.ts';
import { isEmpty, NO_COLLECTION, readCollection, writeCollection } from '../../model/collection.ts';
import { settings, update } from './settings.ts';

const KEY = 'tavern-ledger.collection';

/** No collection is larger. The browser would need very long for a film that somebody drops by mistake. */
const MOST_BYTES = 10_000_000;

/** What happened to the collection. `ignored` is as in `readCollection`, and `cards` says which cards were marked. */
export type News =
  | { kind: 'loaded'; ignored: number }
  | { kind: 'all' | 'none'; cards: string }
  | { kind: 'cleared' | 'saved' | 'back' | 'unreadable' | 'nothing-inside' | 'other-tab' };

export const news = signal<News | null>(null);

/** Whether the browser keeps the collection for the next visit. */
export const isKept = signal(true);

/** The collection before the last large change, undefined if there is nothing to take back. */
export const before = signal<Collection | null | undefined>(undefined);

/** The stored text that the page knows. */
let known: string | null = null;

/** The collection of the last visit. The page calls it once. */
export function openCollection(): Collection | null {
  try {
    known = localStorage.getItem(KEY);
    // A browser that keeps nothing often says so only here. The player should know it before the work begins.
    localStorage.setItem(`${KEY}.test`, '');
    localStorage.removeItem(`${KEY}.test`);
  } catch {
    isKept.value = false;
  }
  addEventListener('storage', ({ key }) => {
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
    set(change(settings.value.collection ?? NO_COLLECTION));
    news.value = what;
  });
}

export function takeBack() {
  batch(() => {
    set(before.value ?? NO_COLLECTION);
    before.value = undefined;
    news.value = { kind: 'back' };
  });
}

/** Without anything to read in the file, the present collection stays. */
export async function loadFile(file: Blob) {
  const content = file.size > MOST_BYTES ? 'not-a-collection' : readCollection(await file.text().catch(() => ''));
  if (content === 'not-a-collection') news.value = { kind: 'unreadable' };
  else if (isEmpty(content.collection)) news.value = { kind: 'nothing-inside' };
  else editMany(() => content.collection, { kind: 'loaded', ignored: content.ignored });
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
