// What a new build changed, and the records that it needs in the files that people write.

import { cardsAt } from '../../src/model/data.ts';
import type { Data, Pack, Reason, SetInfo, Version } from '../../src/model/types.ts';
import { isLeftOut } from './cards.ts';
import { MINI_SET_CORRECTIONS, SET_CORRECTIONS } from './corrections.ts';
import type { Patch, RawCard } from './fetch.ts';
import { preparedVersion, versionOf } from './timeline.ts';

export interface News {
  /** Sets that `Data.sets` does not have. */
  newSets: string[];
  newCards: { id: number; name: string; set: string; mini: boolean }[];
  /** One entry for each change. `set` is the set of the card after it. */
  changedCards: { id: number; name: string; what: 'set' | 'rarity' | 'classes'; set: string }[];
  goneCards: number[];
}

/** Records for the files of `data/`. One with a known id takes the place of the old record. */
export interface Records {
  versions: Version[];
  sets: SetInfo[];
  packs: Pack[];
}

const NOTE = 'The daily check for new cards proposed this record, and nobody has checked it yet.';
const REASONS: Reason[] = ['set', 'mini-set', 'rotation', 'rules'];

/** Compares the cards of a build with the newest version of the data. */
export function findNews(data: Data, latest: RawCard[], build: number): News {
  const corrected = new Map(SET_CORRECTIONS
    .filter(({ builds: [first, last] }) => first <= build && build <= last)
    .flatMap(({ cards, set }) => Object.keys(cards).map((id) => [Number(id), set] as const)));
  const miniOf = new Map(MINI_SET_CORRECTIONS.map(({ id, mini }) => [id, mini]));
  const known = new Map(cardsAt(data, data.versions.length - 1).map((card) => [card.id, card]));
  const news: News = { newSets: [], newCards: [], changedCards: [], goneCards: [] };
  const found = new Set(corrected.keys());

  for (const { id, name, rarity, classes, mini, ...card } of latest) {
    if (id === null) continue;
    const set = corrected.has(id) ? corrected.get(id) : card.set;
    // Every player owns the cards with the rarity FREE, see `readHistory`.
    if (!set || isLeftOut(set) || rarity === 'FREE') continue;
    found.add(id);
    if (!data.sets.some((info) => info.id === set) && !news.newSets.includes(set)) news.newSets.push(set);
    const before = known.get(id);
    if (!before) {
      news.newCards.push({ id, name, set, mini: miniOf.get(id) ?? mini });
      continue;
    }
    if (before.set !== set) news.changedCards.push({ id, name, what: 'set', set });
    if (before.rarity !== rarity?.toLowerCase()) news.changedCards.push({ id, name, what: 'rarity', set });
    if (before.classes.join() !== classes.join()) news.changedCards.push({ id, name, what: 'classes', set });
  }
  news.goneCards = [...known.keys()].filter((id) => !found.has(id));
  return news;
}

/**
 * The records without which the changes of a build have no version. Changes that need none, for example
 * new gifts, give nothing. The script cannot know the day of a release, the packs of a year and the prices.
 */
export function draftRecords(data: Data, news: News, patch: Patch): Records {
  const { versions, sets } = data;
  const infoOf = (set: string) => sets.find(({ id }) => id === set);
  const before = new Map(cardsAt(data, versions.length - 1).map((card) => [card.id, card]));
  const moved = news.changedCards.filter(({ what }) => what === 'set');
  const changes = [
    ...news.newCards,
    ...moved.map(({ id, set }) => ({ id, set, mini: before.get(id)!.mini })),
    ...[...moved.map(({ id }) => id), ...news.goneCards].map((id) => before.get(id)!),
  ].filter(({ id, set, mini }) => versionOf({ date: patch.date, card: id, set, mini }, versions, sets) === null);
  if (changes.length === 0) return { versions: [], sets: [], packs: [] };

  // If a version comes soon, the build prepares it, and this also gives one version to one day.
  const prepared = versions[preparedVersion(versions, patch.date)] as Version | undefined;
  const date = prepared?.date ?? patch.date;
  const proposed = (note?: string) =>
    ({ estimate: true, note: [note, NOTE, patch.note ?? 'The day is that of the build.'].filter(Boolean).join(' ') });

  const newSets = [...new Set(changes.map(({ set }) => set))].filter((set) => !infoOf(set));
  const miniSets = new Set(changes.filter(({ set, mini }) => mini && !infoOf(set)?.miniSetReleased).map(({ set }) => set));
  const reasons = new Set<Reason>(prepared?.reasons);
  // The game forgets the mark of the mini-set for a card now and then, so all cards of such a set count.
  if (newSets.length > 0 || changes.some(({ set }) => !miniSets.has(set))) reasons.add('set');
  if (miniSets.size > 0) reasons.add('mini-set');

  return {
    versions: [{
      id: date,
      date,
      build: patch.build,
      patch: patch.patch,
      reasons: REASONS.filter((reason) => reasons.has(reason)),
      sets: [...new Set([...prepared?.sets ?? [], ...changes.map(({ set }) => set).sort()])],
      source: prepared?.source ?? patch.source,
      ...proposed(prepared?.note),
    }],
    sets: [
      ...newSets.map((id): SetInfo => ({
        id,
        kind: 'pack',
        released: date,
        miniSetReleased: miniSets.has(id) ? date : null,
        standardUntil: null,
        source: patch.source,
        ...proposed(),
      })),
      ...sets.filter(({ id }) => miniSets.has(id)).map((info): SetInfo =>
        ({ ...info, miniSetReleased: date, ...proposed(info.note) })),
    ],
    packs: newSets.flatMap((set) => {
      const id = set.toLowerCase().replaceAll('_', '-');
      const rest = { sets: [set], class: null, from: date, to: null, sold: [{ from: date, to: null }], source: patch.source };
      return [
        { id, type: 'expansion', drops: 'normal', ...rest, ...proposed() },
        // Every expansion since April 2023 has one from its first day.
        { id: `golden-${id}`, type: 'golden', drops: 'golden-expansion', ...rest, ...proposed() },
      ] satisfies Pack[];
    }),
  };
}

/**
 * Drafts the records for several new builds, the oldest first. Returns the data with them and the records alone.
 *
 * It goes from the newest build to the oldest: the game gets a few cards of an expansion weeks before the
 * others, and only the build with the last of them is near the release.
 */
export function draftVersions(data: Data, builds: { patch: Patch; cards: RawCard[] }[]): [Data, Records] {
  const news = builds.map(({ patch, cards }) => findNews(data, cards, patch.build));
  let drafted = data;
  for (let index = builds.length - 1; index >= 0; index--) {
    const own = index === 0 ? news[0] : newsSince(news[index], news[index - 1]);
    drafted = addRecords(drafted, draftRecords(drafted, own, builds[index].patch));
  }
  return [drafted, {
    versions: drafted.versions.filter((version) => !data.versions.includes(version)),
    sets: drafted.sets.filter((set) => !data.sets.includes(set)),
    packs: drafted.packs.filter((pack) => !data.packs.includes(pack)),
  }];
}

/** The news that an earlier build did not have yet. */
function newsSince(news: News, before: News): News {
  const isNew = <T>(entries: T[]) => {
    const old = new Set(entries.map((entry) => JSON.stringify(entry)));
    return (entry: T) => !old.has(JSON.stringify(entry));
  };
  return {
    newSets: news.newSets.filter(isNew(before.newSets)),
    newCards: news.newCards.filter(isNew(before.newCards)),
    changedCards: news.changedCards.filter(isNew(before.changedCards)),
    goneCards: news.goneCards.filter(isNew(before.goneCards)),
  };
}

/** Puts records into the data: versions by their day, sets at the end and packs after the last one of their type. */
export function addRecords(data: Data, { versions, sets, packs }: Records): Data {
  const replaced = <T extends { id: string }>(entries: T[], records: T[]) =>
    entries.map((entry) => records.find(({ id }) => id === entry.id) ?? entry);
  const added = <T extends { id: string }>(entries: T[], records: T[]) =>
    records.filter(({ id }) => !entries.some((entry) => entry.id === id));

  const allPacks = replaced(data.packs, packs);
  for (const pack of added(data.packs, packs)) {
    const last = allPacks.findLastIndex(({ type }) => type === pack.type);
    allPacks.splice(last < 0 ? allPacks.length : last + 1, 0, pack);
  }
  return {
    ...data,
    versions: [...replaced(data.versions, versions), ...added(data.versions, versions)]
      .sort((a, b) => (a.date < b.date ? -1 : 1)),
    sets: [...replaced(data.sets, sets), ...added(data.sets, sets)],
    packs: allPacks,
  };
}

/** Gives each version the last build that was live on its day. A newer build can change it only for the newest versions. */
export function nameBuilds(versions: Version[], patches: Patch[]): Version[] {
  return versions.map((version) => {
    const live = patches.findLast(({ date }) => date <= version.date);
    if (!live || (live.build === version.build && live.patch === version.patch)) return version;
    return { ...version, build: live.build, patch: live.patch };
  });
}
