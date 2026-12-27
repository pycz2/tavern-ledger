// What the player chose, the link that says the same, and the calculation that follows both.

import { batch, computed, effect, type ReadonlySignal, signal } from '@preact/signals';

import type { Collection, Settings } from '../../model/buildRequest.ts';
import type { EngineRunner } from '../../model/runner.ts';
import type { Data } from '../../model/types.ts';
import { type Calculation, calculate } from '../calc/calculation.ts';
import { DEFAULT_CONFIDENCE, defaultSettings, fromLink, isPlace, toLink } from './link.ts';

/**
 * So many milliseconds after the last change the calculation starts and the address changes. Safari takes no more than
 * 100 new addresses in 10 seconds, and a slider gives more.
 */
const PAUSE = 200;

// Everything here gets its first real value from `start`, and the page is drawn only after that.
let data: Data;
let runner: EngineRunner;
const chosen = signal<Settings>(null!);

export const settings: ReadonlySignal<Settings> = chosen;

/** In percent. It changes nothing in the calculation, so the page may set it at any time. */
export const confidence = signal(DEFAULT_CONFIDENCE);

export const calculation = signal<Calculation>({
  status: 'running', emptyGoal: false, same: false, then: { kind: 'waiting' }, now: { kind: 'waiting' },
});

/** `calculation` still belongs to earlier settings: there is no answer for the new ones yet. */
export const stale = signal(true);

/** The settings that `calculation` belongs to. Null before the first answer. */
export const calculatedSettings = signal<Settings | null>(null);

/** The last link had something that the site does not know. The first change of the player ends this. */
export const hasLinkFlaws = signal(false);

/** The full address of the page with the present settings. The address bar gets it a moment later. */
export const pageLink = computed(() => {
  // Before `start` the address is all there is.
  if (settings.value === null) return location.href;
  return location.origin + location.pathname + location.search + toLink(data, settings.value, confidence.value);
});

/** Every setting is as at the first visit, so the link has nothing to say. */
export const isUsual = computed(() => toLink(data, settings.value, confidence.value) === '');

/** What `confidence` was right after the last link. */
let linkConfidence = DEFAULT_CONFIDENCE;
let running: { cancel(): void } | undefined;
let nextRun: ReturnType<typeof setTimeout> | undefined;
let nextLink: ReturnType<typeof setTimeout> | undefined;

/** Reads the address and starts the first calculation. The page calls it once. `collection` is from an earlier visit. */
export function start(gameData: Data, engine: EngineRunner, collection: Collection | null = null) {
  data = gameData;
  runner = engine;
  readAddress(collection);
  run();
  addEventListener('hashchange', () => readAddress());
  // The page sets the confidence without `update`.
  effect(() => {
    if (confidence.value !== linkConfidence) hasLinkFlaws.value = false;
  });
  effect(() => {
    const link = toLink(data, settings.value, confidence.value);
    clearTimeout(nextLink);
    nextLink = setTimeout(() => writeAddress(link), PAUSE);
  });
}

export function update(change: Partial<Settings>) {
  batch(() => {
    hasLinkFlaws.value = false;
    apply({ ...settings.value, ...change });
  });
}

export function updateGoal(change: Partial<Settings['goal']>) {
  update({ goal: { ...settings.value.goal, ...change } });
}

/**
 * The usual settings. The collection stays, because it is no setting for the player. "Back" in the browser returns to
 * the settings before.
 */
export function reset() {
  const before = toLink(data, settings.value, confidence.value);
  replaceAddress(before);
  history.pushState(null, '', before || location.pathname + location.search);
  batch(() => {
    confidence.value = DEFAULT_CONFIDENCE;
    update({ ...defaultSettings(data), collection: settings.value.collection });
  });
}

/** Runs the same calculation again after a failure. */
export function retry() {
  stale.value = true;
  run();
}

function apply(next: Settings) {
  running?.cancel();
  chosen.value = next;
  stale.value = true;
  clearTimeout(nextRun);
  nextRun = setTimeout(run, PAUSE);
}

function run() {
  clearTimeout(nextRun);
  running?.cancel();
  const current = settings.value;
  running = calculate(data, runner, current, (next) => {
    // Half of an answer does not take the place of a whole one, or most of the page would vanish for a moment.
    if (stale.value && calculatedSettings.value !== null && isHalf(next)) return;
    batch(() => {
      calculation.value = next;
      calculatedSettings.value = current;
      stale.value = false;
    });
  });
}

/** One side has its first answer, and the other one is still to come. */
function isHalf({ status, emptyGoal, then, now }: Calculation): boolean {
  return status === 'running' && !emptyGoal && (then.kind === 'waiting' || now.kind === 'waiting');
}

/** Also when the player pastes another link into the address bar. */
function readAddress(collection = settings.value?.collection ?? null) {
  const isPlaceOnly = isPlace(location.hash);
  if (isPlaceOnly && settings.value !== null) {
    // The browser has already gone there. The address must say again what the page shows.
    replaceAddress(toLink(data, settings.value, confidence.value));
    return;
  }
  const link = fromLink(data, isPlaceOnly ? '' : location.hash);
  batch(() => {
    // A link never has a collection.
    apply({ ...link.settings, collection });
    linkConfidence = confidence.value = link.confidence;
    hasLinkFlaws.value = link.ignored.length > 0;
  });
}

function writeAddress(link: string) {
  const shown = fromLink(data, location.hash);
  // An address that already means the same stays as it is, even if it has flaws or could be shorter.
  if (link === toLink(data, shown.settings, shown.confidence)) return;
  replaceAddress(link);
}

function replaceAddress(link: string) {
  history.replaceState(null, '', link || location.pathname + location.search);
}
