// Checks of the data files. Every check returns one line for each problem.

import { cardsAt } from '../../src/model/data.ts';
import type { CardSpan, Data } from '../../src/model/types.ts';
import { LATE_ADDITIONS, SET_CORRECTIONS } from './corrections.ts';
import { type BuildChanges, correctedChanges, versionOf } from './timeline.ts';

/** Problems inside the data files, without the card data. */
export function validate(data: Data): string[] {
  return [...checkVersions(data), ...checkSets(data), ...checkCards(data)];
}

function checkVersions({ versions, sets, cards }: Data): string[] {
  const problems: string[] = [];
  versions.forEach((version, index) => {
    const report = (problem: string) => problems.push(`version ${version.date}: ${problem}`);
    if (index > 0 && version.date <= versions[index - 1].date) report('is not in order');
    if (!isDate(version.date)) report('has no date like 2014-12-08');
    if (version.id !== version.date) report(`has the id ${version.id}`);
    if (!version.patch.endsWith(`.${version.build}`)) report(`build ${version.build} is not in patch ${version.patch}`);
    if (!version.source.startsWith('https://')) report('has no source');
    if (version.reasons.length === 0) report('has no reason');

    const released = sets.some((set) => set.released === version.date);
    const miniSet = sets.some((set) => set.miniSetReleased === version.date);
    const rotation = sets.some((set) => set.standardUntil === version.date && set.released < version.date);
    const says = (reason: string) => (version.reasons as string[]).includes(reason);
    if (released && !says('set')) report('releases a set without the reason set');
    if (miniSet !== says('mini-set')) report(`mini-set is ${miniSet ? 'not ' : ''}a reason`);
    if (rotation !== says('rotation')) report(`rotation is ${rotation ? 'not ' : ''}a reason`);

    // The other way round, a change of a set that is not named, is an unexplained change.
    const changed = new Set(cards.filter(({ from, to }) => from === index || to === index - 1).map(({ set }) => set));
    for (const set of version.sets) if (!changed.has(set)) report(`names ${set}, but no card of it changed`);
  });
  return problems;
}

function checkSets({ versions, sets, cards }: Data): string[] {
  const problems: string[] = [];
  const dates = new Set(versions.map((version) => version.date));
  for (const set of sets) {
    const report = (problem: string) => problems.push(`set ${set.id}: ${problem}`);
    if (sets.find(({ id }) => id === set.id) !== set) report('is there twice');
    if (!set.source.startsWith('https://')) report('has no source');
    if (!cards.some((card) => card.set === set.id)) report('has no card');
    for (const date of [set.released, set.miniSetReleased, set.standardUntil]) {
      if (date !== null && !isDate(date)) report(`${date} is not a date like 2014-12-08`);
    }
    // Gifts make no version of their own.
    if (set.kind !== 'reward' && !dates.has(set.released)) report(`no version on its release day ${set.released}`);
    if (set.miniSetReleased && !dates.has(set.miniSetReleased)) {
      report(`no version on the release day of the mini-set ${set.miniSetReleased}`);
    }
    if (set.standardUntil !== null && set.standardUntil < set.released) report('left Standard before the release');
  }
  return problems;
}

function checkCards({ versions, sets, cards }: Data): string[] {
  const problems: string[] = [];
  const known = new Set(sets.map(({ id }) => id));
  const byId = Map.groupBy(cards, ({ id }) => id);
  for (const card of cards) {
    const report = (problem: string) => problems.push(`card ${card.id} in ${card.set}: ${problem}`);
    if (!known.has(card.set)) report('unknown set');
    if (card.classes.length === 0) report('has no class');
    if (!(0 <= card.from && card.from <= (card.to ?? card.from) && (card.to ?? card.from) < versions.length)) {
      report(`impossible span ${card.from} to ${card.to}`);
    }
    const overlaps = (other: CardSpan) =>
      other !== card && card.from <= other.from && other.from <= (card.to ?? versions.length);
    if (byId.get(card.id)!.some(overlaps)) report('is in two sets in the same version');
  }
  return problems;
}

function isDate(text: string): boolean {
  return /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(text));
}

/** Changes in the card data that no line of the timeline explains. */
export function unexplainedChanges(
  { versions, sets, cards }: Data, builds: BuildChanges[], corrections = SET_CORRECTIONS,
  nameOf: (card: number, set: string) => string = String,
): string[] {
  const miniCards = new Set(cards.filter(({ mini }) => mini).map(({ id }) => id));
  const unexplained = new Map<string, string[]>();
  for (const { build, card, from, to } of correctedChanges(builds, corrections)) {
    for (const [set, verb] of [[from, 'left'], [to, 'appeared in']] as const) {
      if (set === null) continue;
      if (versionOf({ date: build.date, card, set, mini: miniCards.has(card) }, versions, sets) !== null) continue;
      const key = `build ${build.patch} of ${build.date}: cards ${verb} ${set} without a version`;
      unexplained.set(key, [...(unexplained.get(key) ?? []), nameOf(card, set)]);
    }
  }
  return [...unexplained].map(([key, names]) => `${key}: ${names.join(', ')}`);
}

/**
 * Compares each version with the card data of its build: `cardsAt` must give the same sets,
 * except sets that were not released yet. This does not use `versionOf`.
 */
export function mismatchedVersions(data: Data, builds: BuildChanges[], corrections = SET_CORRECTIONS): string[] {
  const { versions, sets, cards } = data;
  const problems: string[] = [];
  const miniCards = new Set(cards.filter(({ mini }) => mini).map(({ id }) => id));
  const late = new Set(LATE_ADDITIONS.map(({ id }) => id));
  const changes = correctedChanges(builds, corrections);
  const setOf = new Map<number, string>();
  let read = 0;

  versions.forEach((version, index) => {
    const live = builds.findLast(({ date }) => date <= version.date);
    if (live?.build !== version.build || live.patch !== version.patch) {
      problems.push(`version ${version.date}: the build is ${version.patch}, but ${live?.patch} was live`);
    }
    for (; read < changes.length && changes[read].build.date <= version.date; read++) {
      const { card, to } = changes[read];
      if (to === null) setOf.delete(card);
      else setOf.set(card, to);
    }

    // Gifts and late additions may come in the middle of a version.
    const compared = (id: number, set: string) => {
      const info = sets.find((info) => info.id === set);
      return !late.has(id) && info?.kind !== 'reward' && info?.kind !== 'free';
    };
    const released = (id: number, set: string) => {
      const info = sets.find((info) => info.id === set);
      const release = miniCards.has(id) ? info?.miniSetReleased : info?.released;
      return release != null && release <= version.date;
    };
    const expected = new Set<string>();
    for (const [id, set] of setOf) if (compared(id, set) && released(id, set)) expected.add(`${set} ${id}`);
    const found = new Set<string>();
    for (const { id, set } of cardsAt(data, index)) if (compared(id, set)) found.add(`${set} ${id}`);
    for (const card of expected.difference(found)) problems.push(`version ${version.date}: ${card} is missing`);
    for (const card of found.difference(expected)) problems.push(`version ${version.date}: ${card} is not in the build`);
  });
  return problems;
}
