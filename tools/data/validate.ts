// Checks of the data files. Every check returns one line for each problem.

import { cardsAt, isSold } from '../../src/model/data.ts';
import type { CardSpan, CoreSpan, Data, EngineDrop, Price, Sourced } from '../../src/model/types.ts';
import { LATE_ADDITIONS, SET_CORRECTIONS } from './corrections.ts';
import { type BuildChanges, correctedChanges, versionOf } from './timeline.ts';

/** The day of patch 24.2, see https://hearthstone.wiki.gg/wiki/Patch_24.2.0.148211 */
const RUNESTONES_FROM = '2022-08-30';

/** Problems inside the data files, without the card data. */
export function validate(data: Data): string[] {
  return [
    ...checkVersions(data), ...checkSets(data), ...checkCards(data), ...checkCore(data),
    ...checkRules(data), ...checkPacks(data), ...checkSignature(data), ...checkPrices(data),
  ];
}

function checkVersions({ versions, sets, cards }: Data): string[] {
  const problems: string[] = [];
  versions.forEach((version, index) => {
    const report = (problem: string) => problems.push(`version ${version.date}: ${problem}`);
    if (index > 0 && version.date <= versions[index - 1].date) report('is not in order');
    if (!isDate(version.date)) report('has no date like 2014-12-08');
    if (version.id !== version.date) report(`has the id ${version.id}`);
    if (!`.${version.patch}`.endsWith(`.${version.build}`)) report(`build ${version.build} is not in patch ${version.patch}`);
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
    if (set.standardUntil !== null) {
      if (set.standardUntil < set.released) report('left Standard before the release');
      if (set.kind !== 'reward' && !dates.has(set.standardUntil)) {
        report(`no version on ${set.standardUntil}, when it left Standard`);
      }
    }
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
    if (!isPossible(card, versions.length)) report(`impossible span ${card.from} to ${card.to}`);
    if (byId.get(card.id)!.some((other) => overlaps(card, other))) report('is in two sets in the same version');
  }
  return problems;
}

function checkCore({ versions, cards, core }: Data): string[] {
  const problems: string[] = [];
  const cardsOf = Map.groupBy(cards, ({ id }) => id);
  const byId = Map.groupBy(core, ({ id }) => id);
  for (const span of core) {
    const report = (problem: string) => problems.push(`Core copy ${span.core} of card ${span.id}: ${problem}`);
    if (cardsOf.has(span.core)) report('is a card of its own');
    if (byId.get(span.id)!.some((other) => overlaps(span, other))) report('is there twice in the same version');
    if (!isPossible(span, versions.length)) {
      report(`impossible span ${span.from} to ${span.to}`);
      continue;
    }
    const originals = { cards: cardsOf.get(span.id) ?? [] };
    for (let version = span.from; version <= (span.to ?? versions.length - 1); version++) {
      if (cardsAt(originals, version).length === 0) report(`no such card in version ${versions[version].date}`);
    }
  }
  return problems;
}

function checkRules({ rules }: Data): string[] {
  const problems: string[] = [];
  rules.forEach((set, index) => {
    const { from, drops } = set;
    const report = (problem: string) => problems.push(`rules from ${from}: ${problem}`);
    checkSource(set, report);
    if (!isDate(from)) report('has no date like 2014-12-08');
    if (index > 0 && from <= rules[index - 1].from) report('is not in order');
    for (const [name, table] of Object.entries(drops)) {
      if (table === null) continue;
      checkSource(table, (problem) => report(`${name} ${problem}`));
      if (table.drops.some((drop, i) => i > 0 && worth(drop) >= worth(table.drops[i - 1]))) {
        report(`${name} rows are not from the most valuable to the simplest`);
      }
    }
  });
  return problems;
}

/** Orders the rows of a drop table: first the rarity, then the quality. */
function worth({ rarity, quality }: EngineDrop): number {
  return 3 * ['common', 'rare', 'epic', 'legendary'].indexOf(rarity) + ['normal', 'golden', 'signature'].indexOf(quality);
}

function checkPacks({ sets, cards, rules, packs }: Data): string[] {
  const problems: string[] = [];
  const known = new Set(sets.map(({ id }) => id));
  const classes = new Set(cards.flatMap((card) => card.classes));
  for (const pack of packs) {
    const report = (problem: string) => problems.push(`pack ${pack.id}: ${problem}`);
    if (packs.find(({ id }) => id === pack.id) !== pack) report('is there twice');
    checkSource(pack, report);
    for (const set of Array.isArray(pack.sets) ? pack.sets : []) if (!known.has(set)) report(`unknown set ${set}`);
    for (const joined of pack.joined ?? []) {
      checkSource(joined, (problem) => report(`${joined.set} ${problem}`));
      if (!known.has(joined.set)) report(`unknown set ${joined.set}`);
      if (!isDate(joined.from)) report(`${joined.from} is not a date like 2014-12-08`);
    }
    if (pack.class !== null && !classes.has(pack.class)) report(`unknown class ${pack.class}`);
    if (!isRange(pack)) report(`impossible dates ${pack.from} to ${pack.to}`);

    pack.sold.forEach((sale, index) => {
      if (!isRange(sale)) report(`impossible sale from ${sale.from} to ${sale.to}`);
      if (sale.from < pack.from) report(`is on sale from ${sale.from}, but exists from ${pack.from}`);
      const before = pack.sold[index - 1];
      if (before && (before.to === null || before.to >= sale.from)) report('sales are not in order');
    });

    rules.forEach(({ from, drops }, index) => {
      const start = from < pack.from ? pack.from : from;
      const next = rules[index + 1]?.from ?? null;
      const applies = (next === null || start < next) && (pack.to === null || start <= pack.to);
      if (applies && drops[pack.drops] === null) report(`no drop table ${pack.drops} on ${start}`);
    });
  }
  return problems;
}

function checkSignature({ sets, cards, signature }: Data): string[] {
  const problems: string[] = [];
  const legendary = new Set(cards.filter(({ rarity }) => rarity === 'legendary').map(({ id }) => id));
  for (const card of signature) {
    const report = (problem: string) => problems.push(`signature card ${card.id}: ${problem}`);
    if (signature.find(({ id }) => id === card.id) !== card) report('is there twice');
    if (!legendary.has(card.id)) report('is not a legendary card');
    if (card.packSet !== undefined && !sets.some(({ id }) => id === card.packSet)) report(`unknown set ${card.packSet}`);
    checkSource(card, report);
    if (!isDate(card.from)) report(`${card.from} is not a date like 2014-12-08`);
  }
  return problems;
}

function checkPrices({ sets, packs, prices }: Data): string[] {
  const problems: string[] = [];
  const nameOf = ({ item }: Price) => ('packType' in item ? item.packType : `${item.set} ${item.what}`);
  const groups = Map.groupBy(prices, (price) => `${nameOf(price)} in ${price.currency}`);
  for (const price of prices) {
    const { item, currency, from } = price;
    const group = `${nameOf(price)} in ${currency}`;
    const report = (problem: string) => problems.push(`price of ${group} from ${from}: ${problem}`);
    checkSource(price, report);
    if (!isRange(price)) report(`impossible dates ${from} to ${price.to}`);
    if (currency === 'runestones' && from < RUNESTONES_FROM) report(`there were no runestones before ${RUNESTONES_FROM}`);
    if (groups.get(group)!.some((other) => other !== price && other.from >= from && other.from <= (price.to ?? '9999'))) {
      report('overlaps with another price');
    }
    for (const bundle of price.bundles ?? []) {
      if (![bundle.packs, bundle.price].every((value) => Number.isInteger(value) && value > 0)) {
        report(`${bundle.price} for ${bundle.packs}`);
      }
    }

    if ('packType' in item) {
      const sold = packs.some((pack) => pack.type === item.packType && isSold(pack, from, currency));
      if (!sold) report('no such pack was on sale');
      continue;
    }
    const set = sets.find(({ id }) => id === item.set);
    const released = set && (item.what === 'mini-set' ? set.miniSetReleased ?? set.released : set.released);
    if (!released) report('unknown set');
    else if (from < released) report(`is on sale before its release on ${released}`);
  }
  return problems;
}

/** Finds a missing source or a missing mark for estimates. The compiler does not see them in the JSON files. */
function checkSource({ source, estimate }: Sourced, report: (problem: string) => void): void {
  if (!/^https:\/\/\S+\.\S+$/.test(source)) report('has no source');
  if (typeof estimate !== 'boolean') report('does not say if it is an estimate');
}

type Span = CardSpan | CoreSpan;

function isPossible({ from, to }: Span, versions: number): boolean {
  return 0 <= from && from <= (to ?? from) && (to ?? from) < versions;
}

/** True if the other span starts while this one lasts. */
function overlaps(span: Span, other: Span): boolean {
  return other !== span && span.from <= other.from && other.from <= (span.to ?? Infinity);
}

function isRange({ from, to }: { from: string; to: string | null }): boolean {
  return isDate(from) && (to === null || (isDate(to) && from <= to));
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
