// Why there is no number, and the changes that would give one.

import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { formatPercent, gameNames, inSentence, listOf, t } from '../i18n/index.ts';
import { filtersToWiden, filtersToWidenTogether, type Filter } from '../model/alternatives.ts';
import { packsNotThere, WHOLE_GOAL } from '../model/availability.ts';
import type { Settings } from '../model/buildRequest.ts';
import type { CardNames } from '../model/names.ts';
import type { Data } from '../model/types.ts';
import type { SideState } from './calc/calculation.ts';
import { loadCardNames } from './data.ts';
import { Note } from './Note.tsx';
import { packName } from './packName.ts';
import { SettingsButton } from './SettingsButton.tsx';
import { type Locale, locale } from './state/preferences.ts';
import { calculatedSettings, settings as presentSettings } from './state/settings.ts';
import { Button } from './ui/Button.tsx';
import { Disclosure } from './ui/Disclosure.tsx';

type When = 'then' | 'now';

/** So many cards are named at once. */
const FIRST_CARDS = 8;

// The reasons belong to the settings of the calculation. The buttons change the present ones, which can already be newer.

/** The goal has no cards on both sides. */
export function EmptyGoal({ data }: { data: Data }) {
  const settings = calculatedSettings.value!;
  const { emptyGoal, trouble } = t.value;
  const filters = filtersToWiden(data, settings);
  // Without a single one that is to blame, several of them can have nothing in this version.
  const together = filters.length > 0 ? [] : filtersToWidenTogether(data, settings);
  const fixes = together.map((filter) => trouble.filters[filter].fix).map((text, i) => (i === 0 ? text : inSentence(text)));
  const goalWith = (names: Filter[]) =>
    ({ goal: { ...presentSettings.value.goal, ...Object.fromEntries(names.map((name) => [name, WHOLE_GOAL[name]])) } });
  return (
    <TroubleText
      text={emptyGoal}
      buttons={filters.length > 0
        ? filters.map((filter, i) => (
          <SettingsButton key={filter} change={goalWith([filter])} isMain={i === 0}>{trouble.filters[filter].fix}</SettingsButton>
        ))
        : (
          <SettingsButton change={goalWith(together.length > 0 ? together : ['sets', 'classes', 'rarities', 'quality'])} isMain>
            {together.length > 0 ? trouble.fixTogether(listOf(fixes.slice(0, -1)), fixes.at(-1)!) : trouble.wholeGoal}
          </SettingsButton>
        )}
    >
      {[...filters, ...together].map((filter) => <p key={filter}>{reasonOf(filter, settings.goal)}</p>)}
    </TroubleText>
  );
}

function reasonOf(filter: Filter, { sets, classes, rarities, quality }: Settings['goal']): string | null {
  const { filters } = t.value.trouble;
  const list = (codes: string | string[], names: (code: string) => string, { reason, none }: typeof filters.sets) => {
    // One word for many of them, for example `standard`.
    if (typeof codes === 'string') return null;
    return codes.length === 0 ? none : reason(listOf(codes.map(names)));
  };
  const { sets: setNames, classes: classNames } = gameNames.value;
  switch (filter) {
    case 'sets': return list(sets, (code) => setNames[code].name, filters.sets);
    case 'classes': return list(classes, (code) => classNames[code], filters.classes);
    case 'rarities': return rarities.length === 0 ? filters.rarities.none : filters.rarities.reason;
    case 'quality': return filters.quality[quality === 'golden' ? 'golden' : 'signature'];
  }
}

export function Trouble({ data, side, when }: {
  data: Data;
  side: Extract<SideState, { kind: 'missing-packs' | 'unreachable' }>;
  when: When;
}) {
  return side.kind === 'missing-packs' ? <MissingPacks data={data} when={when} /> : <OutOfReach side={side} />;
}

function MissingPacks({ data, when }: { data: Data; when: When }) {
  const settings = calculatedSettings.value!;
  const { trouble, packTypes } = t.value;
  const { extra, main } = packsNotThere(data, settings, when);
  const names = extra.map((id) => packName(data.packs.find((pack) => pack.id === id)!, gameNames.value, t.value));
  const ofClass = settings.mainPack === 'class' && settings.packClass !== null
    ? packName(data.packs.find((pack) => pack.class === settings.packClass)!, gameNames.value, t.value)
    : packTypes[settings.mainPack];
  return (
    <TroubleText
      text={main === null ? trouble.added[when](listOf(names)) : trouble.packs[when][main](ofClass)}
      buttons={(
        <>
          {main !== null && (
            <SettingsButton change={{ mainPack: 'expansion', packClass: null }} isMain>
              {trouble.openPacks(packTypes.expansion)}
            </SettingsButton>
          )}
          {extra.length > 0 && (
            <SettingsButton change={{ extraPacks: presentSettings.value.extraPacks.filter(({ id }) => !extra.includes(id)) }} isMain={main === null}>
              {trouble.removePacks}
            </SettingsButton>
          )}
        </>
      )}
    >
      {main !== null && extra.length > 0 && <p>{trouble.added[when](listOf(names))}</p>}
    </TroubleText>
  );
}

function OutOfReach({ side: { missingCopies, cards, ways } }: { side: Extract<SideState, { kind: 'unreachable' }> }) {
  const { goal, dust } = calculatedSettings.value!;
  const { trouble, packTypes, buyAdventures } = t.value;
  let reason = trouble.neitherPacksNorDust;
  if (dust === 'off') reason = trouble.dustIsOff;
  if (goal.quality === 'signature') reason = trouble.signature;

  // The first one that reaches the whole goal is the best one.
  const fixes: [change: Partial<Settings>, text: string][] = [];
  if (ways?.dustHelps) fixes.push([{ dust: 'extras' }, trouble.useDust]);
  if (ways?.adventuresHelp) fixes.push([{ buyAdventures: true }, buyAdventures]);
  for (const mainPack of ways?.packsForGoal ?? []) {
    fixes.push([{ mainPack, packClass: null }, trouble.openPacks(packTypes[mainPack])]);
  }
  if (ways?.percentInReach) {
    const { percentInReach: percent } = ways;
    fixes.push([{ goal: { ...presentSettings.value.goal, percent } }, trouble.collectLess(formatPercent(percent))]);
  }
  const others = (ways?.packsForGoal.length === 0 && ways.packsForMissing) || [];
  return (
    <TroubleText
      text={`${trouble.unreachable(missingCopies)} ${reason(missingCopies)}`}
      buttons={fixes.map(([change, text], i) => <SettingsButton key={text} change={change} isMain={i === 0}>{text}</SettingsButton>)}
    >
      {cards.length > 0 && <Cards ids={cards} />}
      {others.length > 0 && <p>{trouble.otherPacks(listOf(others.map((type) => packTypes[type])), missingCopies)}</p>}
    </TroubleText>
  );
}

function TroubleText({ text, buttons, children }: { text: string; buttons: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="trouble">
      <Note>{text}</Note>
      {children}
      <div class="trouble-fixes">{buttons}</div>
    </div>
  );
}

function Cards({ ids }: { ids: number[] }) {
  const { names, isFailed, retry } = useCardNames();
  const { trouble, retry: again } = t.value;
  if (isFailed) return <p>{trouble.cardNamesFailed}{' '}<Button onClick={retry}>{again}</Button></p>;
  const list = (ids: number[]) => <ul class="card-names">{ids.map((id) => <li key={id}><bdi>{names?.[id] ?? '…'}</bdi></li>)}</ul>;
  const rest = ids.slice(FIRST_CARDS);
  return (
    <div class="missing-cards">
      <p>{trouble.cards}</p>
      {list(ids.slice(0, FIRST_CARDS))}
      {rest.length > 0 && <Disclosure summary={trouble.moreCards(rest.length)}>{list(rest)}</Disclosure>}
    </div>
  );
}

/** The names come only for a page that needs them. */
function useCardNames() {
  const language = locale.value;
  const [loaded, setLoaded] = useState<{ language: Locale; names: CardNames | null } | null>(null);
  const load = () => {
    setLoaded(null);
    let isWanted = true;
    const finish = (names: CardNames | null) => {
      if (isWanted) setLoaded({ language, names });
    };
    loadCardNames(language).then(finish, () => finish(null));
    return () => {
      isWanted = false;
    };
  };
  useEffect(load, [language]);
  const current = loaded?.language === language ? loaded : null;
  return { names: current?.names, isFailed: current?.names === null, retry: () => void load() };
}
