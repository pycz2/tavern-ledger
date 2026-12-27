// Which version a change in the card data belongs to.
//
// A version lasts until the next one. The card data and the versions do not have the same
// dates: a patch brings the cards of an expansion about a week before the release.

import type { SetInfo, Version } from '../../src/model/types.ts';
import { LATE_ADDITIONS, SET_CORRECTIONS, type SetCorrection } from './corrections.ts';
import type { Patch } from './fetch.ts';

/** What one build changed in the sets, as the card data says it. The first build adds everything. */
export interface BuildChanges extends Patch {
  /** Card numbers by set. A card that moved is in `removed` of one set and in `added` of another. */
  added: Record<string, number[]>;
  removed: Record<string, number[]>;
}

/** A card that changed its set in a build, after the corrections. */
export interface Change {
  build: BuildChanges;
  card: number;
  /** Old and new set, null for no set. */
  from: string | null;
  to: string | null;
}

/** A patch comes at most this number of days before the version that it prepares. */
const PATCH_LEAD_DAYS = 14;

/** Position of the version in force on a date, -1 before the launch of the game. */
export function versionOn(versions: Version[], date: string): number {
  return versions.findLastIndex((version) => version.date <= date);
}

/** Position of the version that a patch of this date prepares, -1 if it comes too early for the next one. */
export function preparedVersion(versions: Version[], date: string): number {
  const next = versions.findIndex((version) => version.date >= date);
  return next >= 0 && daysBetween(date, versions[next].date) <= PATCH_LEAD_DAYS ? next : -1;
}

/**
 * Position of the version that a patch of this date belongs to: the version that it prepares or
 * the one in force. Only for changes that make no version of their own.
 */
export function nearestVersion(versions: Version[], date: string): number {
  const prepared = preparedVersion(versions, date);
  return prepared >= 0 ? prepared : versionOn(versions, date);
}

/** Every change of a set in the order of the builds, with the corrections applied. */
export function correctedChanges(builds: BuildChanges[], corrections: SetCorrection[] = SET_CORRECTIONS): Change[] {
  const raw = new Map<number, string>();
  const corrected = new Map<number, string | null>();
  const changes: Change[] = [];
  for (const build of builds) {
    // Removed first: a card that moved is in both lists.
    for (const ids of Object.values(build.removed)) for (const id of ids) raw.delete(id);
    for (const [set, ids] of Object.entries(build.added)) for (const id of ids) raw.set(id, set);

    const active = new Map<number, string | null>();
    for (const { cards, builds: [first, last], set } of corrections) {
      if (first <= build.build && build.build <= last) for (const id of Object.keys(cards)) active.set(Number(id), set);
    }
    for (const card of new Set([...raw.keys(), ...corrected.keys(), ...active.keys()])) {
      const from = corrected.get(card) ?? null;
      const to = active.has(card) ? active.get(card)! : raw.get(card) ?? null;
      if (from === to) continue;
      corrected.set(card, to);
      changes.push({ build, card, from, to });
    }
  }
  return changes;
}

export interface SetChange {
  date: string;
  card: number;
  set: string;
  mini: boolean;
}

/**
 * Position of the version in which players saw a card enter or leave a set.
 * Null if no line of the timeline explains the change.
 */
export function versionOf({ date, card, set, mini }: SetChange, versions: Version[], sets: SetInfo[]): number | null {
  const info = sets.find(({ id }) => id === set);
  if (!info) return null;

  const release = mini ? info.miniSetReleased : info.released;
  if (release === null) return null;
  if (date < release) {
    const version = versions.findIndex((version) => version.date === release && version.sets.includes(set));
    return version < 0 ? null : version;
  }

  const next = preparedVersion(versions, date);
  if (next >= 0 && versions[next].sets.includes(set)) return next;

  // These cards do not change what packs give, so they make no version of their own.
  const quiet = info.kind === 'free' || info.kind === 'reward' || LATE_ADDITIONS.some(({ id }) => id === card);
  return quiet ? versionOn(versions, date) : null;
}

function daysBetween(first: string, second: string): number {
  return (Date.parse(second) - Date.parse(first)) / 86_400_000;
}
