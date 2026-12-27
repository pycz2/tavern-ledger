// How the answer came about: the way from the goal to the number of packs, with the numbers of the player's own goal.

import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import {
  asLabel, formatMoney, formatNumber, formatPercent, formatShare, formatSmall, formatTenths, t,
} from '../i18n/index.ts';
import { playset, type Settings } from '../model/buildRequest.ts';
import { coreCopiesAt, isCurrencyUsed, momentOf, RARITIES } from '../model/data.ts';
import type { Journal } from '../model/engine.ts';
import {
  bundleCounts, CRAFT, DUST, goalTable, halvesOf, type Odds, oddsOf, type OddsTable, pityCurve, pityStart,
} from '../model/method.ts';
import { quantile, sortedPacks, summarize } from '../model/summary.ts';
import type { Data, Quality, Rarity } from '../model/types.ts';
import { SideName } from './Answer.tsx';
import type { SideState } from './calc/calculation.ts';
import { dropTable } from './estimateText.ts';
import { LineChart } from './LineChart.tsx';
import { REPOSITORY } from './repository.ts';
import { type AnsweredSide, type Side, sidesOf } from './sides.ts';
import { calculatedSettings, confidence, pageLink, stale } from './state/settings.ts';
import { Button } from './ui/Button.tsx';
import { Disclosure } from './ui/Disclosure.tsx';
import { Icon } from './ui/Icon.tsx';
import { classes } from './ui/root.ts';
import { Section } from './ui/Section.tsx';
import './method.css';

/** A side with a request, whether the goal is in reach or not. */
type BuiltSide = Side & { state: Extract<SideState, { kind: 'answer' | 'unreachable' }> };

/** In the place of a number that is still to come. */
const PENDING = '…';

export function Method({ data }: { data: Data }) {
  const all = sidesOf(data);
  const sides = all.filter((side): side is BuiltSide => 'built' in side.state);
  const settings = calculatedSettings.value;
  if (settings === null || sides.length === 0 || all.some(({ state }) => state.kind === 'waiting')) return null;

  const { method: texts } = t.value;
  const answered = sides.filter((side): side is AnsweredSide => side.state.kind === 'answer');
  // Nobody has to buy a pack if even the unluckiest player needs none.
  const buying = answered.filter(({ state }) => sortedPacks(state.batches).at(-1)! > 0);
  const hasPacks = buying.length > 0 || answered.length < sides.length;
  const isNamed = all.length > 1;
  const steps = [
    <GoalStep key="goal" data={data} sides={sides} settings={settings} isNamed={isNamed} />,
    hasPacks && <OddsStep key="odds" data={data} sides={sides} isNamed={isNamed} />,
    hasPacks && <RulesStep key="rules" sides={sides} settings={settings} />,
    hasPacks && <PityStep key="pity" data={data} sides={sides} settings={settings} />,
    buying.length > 0 && <TrialStep key="trial" sides={buying} settings={settings} isNamed={isNamed} />,
    buying.length > 0 && <PlayersStep key="players" sides={buying} isNamed={isNamed} />,
    buying.length > 0 && settings.currencies.length > 0
      && <PriceStep key="price" data={data} sides={buying} settings={settings} isNamed={isNamed} />,
    hasPacks && <LimitsStep key="limits" sides={sides} settings={settings} />,
    answered.length > 0 && <RepeatStep key="repeat" settings={settings} />,
  ].filter((step) => step !== false);
  return (
    <Section title={texts.title} class="method" aria-busy={stale.value}>
      <p>{texts.intro}</p>
      <ol class="steps">{steps}</ol>
    </Section>
  );
}

/** The words of a step, and beside them the numbers. */
function Step({ title, words, children }: { title: string; words: ComponentChildren; children?: ComponentChildren }) {
  return (
    <li class="step">
      <div class="step-words">
        <h4>{title}</h4>
        {words}
      </div>
      {children && <div class="step-numbers">{children}</div>}
    </li>
  );
}

interface Row<S extends Side> {
  name: string;
  /** The first row of a group. The others are its parts. */
  isMain?: boolean;
  /** Null leaves the side without this row. If no side has it, the row is not there. */
  value(side: S): string | null;
}

/** A table like the one of the prices: a column for each side, and groups of rows. */
function Ledger<S extends Side>({ sides, isNamed, groups }: { sides: S[]; isNamed: boolean; groups: Row<S>[][] }) {
  return (
    <table class={classes('ledger', !isNamed && 'is-single')}>
      {isNamed && (
        <thead>
          <tr>
            <td />
            {sides.map((side) => <th key={side.which} scope="col"><SideName side={side} /></th>)}
          </tr>
        </thead>
      )}
      {groups.map((rows, i) => {
        const cells = rows.map(({ name, isMain, value }) => ({ name, isMain, values: sides.map(value) }))
          .filter(({ values }) => values.some((value) => value !== null));
        return cells.length > 0 && (
          <tbody key={i}>
            {cells.map(({ name, isMain, values }) => (
              <tr key={name} class={isMain ? 'is-main' : undefined}>
                <th scope="row">{name}</th>
                {values.map((value, side) => <td key={side}>{value ?? formatNumber(0)}</td>)}
              </tr>
            ))}
          </tbody>
        );
      })}
    </table>
  );
}

/** What is true on one of two days only gets its name. */
function Facts<S extends Side>({ sides, facts }: { sides: S[]; facts: [text: string, isTrue: (side: S) => boolean][] }) {
  return (
    <ul class="step-facts">
      {facts.map(([text, isTrue]) => ({ text, of: sides.filter(isTrue) }))
        .filter(({ of }) => of.length > 0)
        .map(({ text, of }) => (
          <li key={text}>{text}{of.length < sides.length && <>{' '}<SideName side={of[0]} /></>}</li>
        ))}
    </ul>
  );
}

function GoalStep({ data, sides, settings, isNamed }: {
  data: Data;
  sides: BuiltSide[];
  settings: Settings;
  isNamed: boolean;
}) {
  const { goal: texts } = t.value.method;
  const tables = new Map(sides.map((side) => [side, goalTable(side.state.built)]));
  const table = (side: BuiltSide) => tables.get(side)!;
  const every = [...tables.values()];
  const { percent, quality } = settings.goal;
  /** The free copies are normal ones, and they came long after the first versions. */
  const hasCore = ({ when, state: { built } }: BuiltSide) => {
    const core = coreCopiesAt(data, momentOf(data, settings.version, when)!.version);
    return built.request.cards.some(({ wanted }, i) => wanted > 0 && core.has(built.cardIds[i]));
  };
  /** The player wants other numbers of copies than a deck holds. */
  const isChosen = sides[0].state.built.request.cards.some((card) => card.wanted > 0 && card.wanted !== playset(card));
  const some = (number: number) => (number > 0 ? formatNumber(number) : null);
  return (
    <Step
      title={texts.title}
      words={(
        <>
          <p>{(isChosen ? texts.textOfChosen : texts.text)(every[0].cards, every[0].copies)}</p>
          {settings.countCore && quality === 'any' && sides.some(hasCore) && <p>{texts.core}</p>}
          {every.every(({ enough }) => enough === 0) && <p>{texts.nothing}</p>}
        </>
      )}
    >
      <Ledger
        sides={sides} isNamed={isNamed}
        groups={[
          [
            { name: texts.copies, isMain: true, value: (side) => formatNumber(table(side).copies) },
            { name: texts.owned, value: (side) => some(table(side).owned) },
            { name: texts.fromSets, value: (side) => some(table(side).fromSets) },
          ],
          [
            { name: texts.toFind, isMain: true, value: (side) => formatNumber(sum(table(side).toFind)) },
            ...RARITIES.map((rarity, i) => (
              { name: t.value.rarityNames[rarity], value: (side: BuiltSide) => some(table(side).toFind[i]) })),
          ],
          percent < 100
            ? [{ name: texts.enough(formatPercent(percent)), isMain: true, value: (side) => formatNumber(table(side).enough) }]
            : [],
        ]}
      />
    </Step>
  );
}

function OddsStep({ data, sides, isNamed }: { data: Data; sides: BuiltSide[]; isNamed: boolean }) {
  const { odds: texts } = t.value.method;
  const tables = sides.map((side) => ({ side, odds: oddsOf(data, side.state.built) }));
  const kinds = [...new Set(tables.flatMap(({ odds }) => odds.map(({ drops }) => drops)))];
  const isEstimate = sides.some(({ state }) => state.built.estimates.some((key) => key.startsWith('drops:')));
  /** The same kind of packs on both days, or once if nothing has changed. */
  const show = (kind: OddsTable['drops']) => {
    const found = tables.flatMap(({ side, odds }) =>
      odds.filter(({ drops }) => drops === kind).map(({ rows }) => ({ side, rows })));
    const isSame = found.length === sides.length && new Set(found.map(({ rows }) => JSON.stringify(rows))).size === 1;
    const [first, second] = isSame ? found.slice(0, 1) : found;
    return (
      <>
        <OddsRows rows={first.rows} side={isNamed && !isSame ? first.side : null} />
        {/* The days differ by tenths, so one table is enough in sight. */}
        {second && (
          <Disclosure summary={<SideName side={second.side} />}><OddsRows rows={second.rows} side={null} /></Disclosure>
        )}
      </>
    );
  };
  return (
    <Step
      title={texts.title}
      words={(
        <>
          {kinds.some((kind) => kind !== 'catch-up') && <p>{texts.text}</p>}
          {kinds.includes('catch-up') && <p>{texts.catchUp}</p>}
          {isEstimate && <p>{texts.estimate}</p>}
        </>
      )}
    >
      {show(kinds[0])}
      {kinds.slice(1).map((kind) => (
        <Disclosure key={kind} summary={asLabel(dropTable(kind, t.value))}>{show(kind)}</Disclosure>
      ))}
    </Step>
  );
}

function OddsRows({ rows, side }: { rows: Odds[]; side: Side | null }) {
  const { odds: texts } = t.value.method;
  return (
    <table class="ledger">
      <thead>
        <tr>
          <th scope="col">{side ? <SideName side={side} /> : texts.card}</th>
          <th scope="col">{texts.chance}</th>
          <th scope="col">{texts.limit}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ rarity, quality, average, limit }) => (
          <tr key={`${rarity}-${quality}`}>
            <th scope="row">{cardName(rarity, quality)}</th>
            <td>{average < 1 ? formatShare(average) : texts.perPack(formatTenths(average))}</td>
            <td>{limit !== null && formatNumber(limit)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RulesStep({ sides, settings }: { sides: BuiltSide[]; settings: Settings }) {
  const { rules: texts } = t.value.method;
  const { dust, goal } = settings;
  const requestOf = ({ state }: BuiltSide) => state.built.request;
  const rulesOf = (side: BuiltSide) => requestOf(side).rules;
  const packsOf = (side: BuiltSide) => requestOf(side).packs;
  /** The first packs of a kind that the player has never opened, 0 if there is no such kind. */
  const firstPacks = Math.max(0, ...sides.flatMap(packsOf).flatMap(({ content, openedBefore }) =>
    (content.kind === 'fixed' && openedBefore === 0 ? content.drops.map(({ firstWithin }) => firstWithin ?? 0) : [])));
  const hasFirstPacks = (side: BuiltSide) => packsOf(side).some(({ content, openedBefore }) =>
    content.kind === 'fixed' && openedBefore === 0 && content.drops.some(({ firstWithin }) => firstWithin !== null));
  const hasSignatures = (side: BuiltSide) =>
    packsOf(side).some(({ content }) => content.drops.some(({ quality }) => quality === 'signature'));
  const isDustOn = dust !== 'off';
  // The dust from before can be spent even if nothing gives new dust.
  const isCrafting = (side: BuiltSide) => goal.quality !== 'signature' && (isDustOn || requestOf(side).startingDust > 0);
  return (
    <Step
      title={texts.title}
      words={(
        <Facts
          sides={sides}
          facts={[
            [texts.freePacks, (side) => packsOf(side).some(({ gift }) => gift > 0)],
            [texts.choice, (side) => packsOf(side).filter(({ forSale }) => forSale).length > 1],
            [texts.firstPacks(firstPacks), hasFirstPacks],
            ...(['none', 'legendary', 'all'] as const).map((protection): [string, (side: BuiltSide) => boolean] =>
              [texts.protection[protection], (side) => rulesOf(side).protection === protection]),
            [texts.playset, (side) => rulesOf(side).playsetCapInPack],
            [texts.reroll, (side) => hasRerolls(side, settings)],
            [texts.dust[dust], () => true],
            [texts.noSignatureDust, (side) => isDustOn && hasSignatures(side) && !rulesOf(side).signatureDust],
            [texts.upgrade, (side) => isCrafting(side) && goal.quality === 'golden' && rulesOf(side).goldenUpgrade],
            [texts.craft, isCrafting],
          ]}
        />
      )}
    >
      {(isDustOn || sides.some(isCrafting)) && (
        <Disclosure summary={texts.dustTable}>
          <table class="ledger">
            <thead>
              <tr>
                <th scope="col">{t.value.method.odds.card}</th>
                <th scope="col">{texts.disenchant}</th>
                <th scope="col">{texts.create}</th>
              </tr>
            </thead>
            <tbody>
              {(['normal', 'golden'] as const).flatMap((quality, i) => RARITIES.map((rarity) => (
                <tr key={`${rarity}-${quality}`}>
                  <th scope="row">{cardName(rarity, quality)}</th>
                  <td>{formatNumber(DUST[rarity][i])}</td>
                  <td>{formatNumber(CRAFT[rarity][i])}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </Disclosure>
      )}
    </Step>
  );
}

/** An extra copy waits for a better one of the same card. Where the better ones turn into dust at once, none comes. */
function hasRerolls({ state }: BuiltSide, { dust, goal }: Settings): boolean {
  const isDustAtOnce = goal.quality === 'any' && (dust === 'extras-and-premium' || dust === 'outside-goal');
  return state.built.request.rules.reroll && !isDustAtOnce;
}

function PityStep({ data, sides, settings }: { data: Data; sides: BuiltSide[]; settings: Settings }) {
  const { pity: texts } = t.value.method;
  // The curve is almost the same on both days. The current rules have the exact averages.
  const shown = sides.at(-1)!;
  const [{ drops, rows }] = oddsOf(data, shown.state.built);
  const { rarity, quality, average, limit } = rowToShow(rows, settings.goal);
  const isSame = sides.every(({ state }) => {
    const other = rowToShow(oddsOf(data, state.built)[0].rows, settings.goal);
    return other.average === average && other.limit === limit;
  });
  const isPerCard = drops === 'catch-up';
  const curve = pityCurve(average, limit);
  const name = cardName(rarity, quality);
  return (
    <Step
      title={texts.title}
      words={(
        <>
          <p>{texts.text}</p>
          <p>{texts.estimate}</p>
          <Disclosure summary={texts.formula}>
            <p class="formula" dir="ltr"><i>h</i>(<i>n</i>) = <i>a</i> + (1 − <i>a</i>) / (<i>M</i> + 1 − <i>n</i>)</p>
            <dl class="letters">
              <dt>h</dt><dd>{texts.h}</dd>
              <dt>n</dt><dd>{texts.n}</dd>
              <dt>M</dt><dd>{texts.M(formatNumber(limit))}</dd>
              <dt>a</dt><dd>{texts.a(formatSmall(pityStart(average, limit)), formatShare(average))}</dd>
            </dl>
          </Disclosure>
        </>
      )}
    >
      {!isSame && <p><SideName side={shown} /></p>}
      <LineChart
        lines={[{ which: isSame ? 'both' : shown.which, points: curve.map((chance, i) => [i + 1, chance]) }]}
        from={1} to={limit} most={1}
        peak={{ text: formatPercent(100), at: 'end' }}
        mean={{ value: average, text: texts.average(formatShare(average)) }}
        label={texts.label}
        text={(x) => {
          if (x === null) return isPerCard ? texts.explanationForCards(name) : texts.explanation(name);
          const chance = formatShare(curve[x - 1]);
          return isPerCard ? texts.chanceAtCard(formatNumber(x), chance) : texts.chanceAt(formatNumber(x), chance);
        }}
        axis={isPerCard ? t.value.method.odds.card : texts.pack}
        columns={[t.value.method.odds.chance]}
        cells={(x) => [formatShare(curve[x - 1])]}
      />
    </Step>
  );
}

/** The rarest card of the goal that has a limit, in the quality of the goal. Of its lines the one that comes most often. */
function rowToShow(rows: Odds[], { rarities, quality }: Settings['goal']): Odds & { limit: number } {
  const limited = rows.filter((row): row is Odds & { limit: number } => row.limit !== null)
    .sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity) || b.average - a.average);
  const inGoal = limited.filter(({ rarity }) => rarities.includes(rarity));
  return inGoal.find((row) => row.quality === quality) ?? inGoal[0] ?? limited[0];
}

function TrialStep({ sides, settings, isNamed }: { sides: AnsweredSide[]; settings: Settings; isNamed: boolean }) {
  const { trial: texts } = t.value.method;
  /** A number of the account, or a sign that it is still to come. */
  const of = (count: (journal: Journal, side: AnsweredSide) => number) => (side: AnsweredSide) =>
    (side.state.journal ? formatNumber(count(side.state.journal, side)) : PENDING);
  /** A row only for the sides where it can be more than 0. What decides it is known before the account is there. */
  const only = (isThere: (side: AnsweredSide) => boolean, value: (side: AnsweredSide) => string) => (side: AnsweredSide) =>
    (isThere(side) ? value(side) : null);
  const requestOf = ({ state }: AnsweredSide) => state.built.request;
  const giftsOf = (side: AnsweredSide) => sum(requestOf(side).packs.map(({ gift }) => gift));
  const isDustOn = settings.dust !== 'off';
  const before = (journal: Journal, side: AnsweredSide) => requestOf(side).startingDust + journal.dustFromStart;
  /** Until the account is there, this is a guess: copies of whole sets seldom turn into dust, and the player's own ones do. */
  const hadDust = (side: AnsweredSide) => {
    const { journal, built } = side.state;
    if (journal) return before(journal, side) > 0;
    return built.request.startingDust > 0
      || (isDustOn && built.request.cards.some(({ owned }, i) => sum(owned) > built.boughtCopies[i]));
  };
  const hasDust = (side: AnsweredSide) => isDustOn || requestOf(side).startingDust > 0;
  const useful = ({ useful }: Journal) => sum(useful);
  const crafted = ({ crafted }: Journal) => sum(crafted.flat());
  const isCrafting = (side: AnsweredSide) => hasDust(side) && settings.goal.quality !== 'signature';
  const byRarity = (name: string, count: (journal: Journal, rarity: number) => number): Row<AnsweredSide>[] => [
    { name, isMain: true, value: of((journal) => sum(RARITIES.map((_, i) => count(journal, i)))) },
    ...RARITIES.map((rarity, i) => ({ name: t.value.rarityNames[rarity], value: of((journal) => count(journal, i)) })),
  ];
  return (
    <Step
      title={texts.title}
      words={(
        <>
          <p>{texts.text}</p>
          <Halves sides={sides} isNamed={isNamed} />
          <Course sides={sides} isNamed={isNamed} isCrafting={sides.some(isCrafting)} />
        </>
      )}
    >
      <Ledger
        sides={sides} isNamed={isNamed}
        groups={[
          [
            { name: texts.bought, isMain: true, value: of(({ bought }) => sum(bought)) },
            { name: texts.free, isMain: true, value: only((side) => giftsOf(side) > 0, (side) => formatNumber(giftsOf(side))) },
          ],
          [
            { name: texts.cards, isMain: true, value: of(({ cards }) => sum(cards.flat())) },
            { name: texts.useful, value: of(useful) },
            { name: texts.useless, value: of((journal) => sum(journal.cards.flat()) - useful(journal)) },
          ],
          [
            {
              name: texts.dust, isMain: true,
              value: only(hasDust, of((journal, side) => before(journal, side) + sum(journal.dust))),
            },
            { name: texts.dustBefore, value: only(hadDust, of(before)) },
            { name: texts.dustFromPacks, value: only(hadDust, of(({ dust }) => sum(dust))) },
            { name: texts.spent, value: only(hasDust, of(({ dustSpent }) => dustSpent)) },
            { name: texts.left, value: only(hasDust, of(({ dustLeft }) => dustLeft)) },
          ],
          [
            { name: texts.collected, isMain: true, value: of((journal) => useful(journal) + crafted(journal)) },
            { name: texts.found, value: of(useful) },
            { name: texts.crafted, value: only(isCrafting, of(crafted)) },
          ],
        ]}
      />
      <Disclosure summary={texts.details}>
        <Ledger
          sides={sides} isNamed={isNamed}
          groups={[
            byRarity(texts.cards, ({ cards }, i) => sum(cards[i])),
            byRarity(texts.foundCopies, ({ useful }, i) => useful[i]),
            ...(isDustOn
              ? [byRarity(texts.dusted, ({ dusted }, i) => sum(dusted[i])), byRarity(texts.dustGained, ({ dust }, i) => dust[i])]
              : []),
            ...(sides.some(isCrafting) ? [byRarity(texts.craftedCopies, ({ crafted }, i) => sum(crafted[i]))] : []),
          ]}
        />
      </Disclosure>
    </Step>
  );
}

/** Why the last cards take so long. Only where the first half of the packs did give much more than the second. */
function Halves({ sides, isNamed }: { sides: AnsweredSide[]; isNamed: boolean }) {
  const { trial: texts } = t.value.method;
  // With less than this the numbers would not show what the text says.
  const FEWEST_PACKS = 5;
  const LEAST_RATIO = 1.5;
  const halves = sides.flatMap((side) => {
    const { journal } = side.state;
    if (!journal) return [];
    const [first, rest] = halvesOf(journal);
    return first.packs >= FEWEST_PACKS && first.copies >= LEAST_RATIO * rest.copies ? [{ side, first, rest }] : [];
  });
  if (halves.length < sides.length) return null;
  return (
    <>
      {halves.map(({ side, first, rest }) => (
        <p key={side.which}>
          {isNamed && <><SideName side={side} /><br /></>}
          {texts.halves(first.packs, first.copies, rest.packs, rest.copies)}
        </p>
      ))}
      <p>{texts.why}</p>
    </>
  );
}

/** How the missing copies become fewer from pack to pack. */
function Course({ sides, isNamed, isCrafting }: { sides: AnsweredSide[]; isNamed: boolean; isCrafting: boolean }) {
  const { trial: texts } = t.value.method;
  const courses = sides.flatMap(({ which, state: { journal } }) => (journal ? [{ which, course: journal.course }] : []));
  const last = Math.max(1, ...courses.map(({ course }) => course.at(-1)![0]));
  const most = Math.max(1, ...sides.map(({ state }) => goalTable(state.built).enough));
  /** Between two points the line is straight, and so is this number. After the last pack nothing is missing. */
  const missingAt = (course: Journal['course'], packs: number) => {
    const next = course.findIndex(([at]) => at >= packs);
    if (next < 0) return formatNumber(0);
    const [[x, y], [beforeX, beforeY]] = [course[next], course[Math.max(next - 1, 0)]];
    return formatNumber(x === packs ? y : beforeY + (y - beforeY) * (packs - beforeX) / (x - beforeX));
  };
  const cells = (packs: number) => courses.map(({ course }) => missingAt(course, packs));
  return (
    <>
      {isNamed && sides.length > 1 && (
        <p class="plan-sides" aria-hidden="true">{sides.map((side) => <SideName key={side.which} side={side} />)}</p>
      )}
      <LineChart
        lines={courses.map(({ which, course }) => ({ which, points: course, drops: course.at(-1)![1] > 0 }))}
        from={0} to={last} most={most}
        peak={{ text: formatNumber(most), at: 'start' }}
        label={texts.label}
        text={(packs) => {
          if (packs === null) return isCrafting ? texts.explanationWithDust : texts.explanation;
          const [first, second] = cells(packs);
          return second === undefined ? texts.missing(packs, first) : texts.missingBoth(packs, first, second);
        }}
        axis={texts.packs}
        columns={sides.map((side) => <SideName key={side.which} side={side} />)}
        cells={(packs) => (courses.length < sides.length ? sides.map(() => PENDING) : cells(packs))}
      />
    </>
  );
}

function PlayersStep({ sides, isNamed }: { sides: AnsweredSide[]; isNamed: boolean }) {
  const { players: texts } = t.value.method;
  const percent = formatPercent(confidence.value);
  const packsOf = ({ state }: AnsweredSide) => sortedPacks(state.batches);
  const summaryOf = ({ state }: AnsweredSide) => summarize(state.batches, confidence.value / 100);
  return (
    <Step
      title={texts.title(Math.min(...sides.map(({ state }) => state.trials)))}
      words={(
        <>
          <p>{texts.text(percent)}</p>
          <p class="hint">{texts.errorHint}</p>
        </>
      )}
    >
      <Ledger
        sides={sides} isNamed={isNamed}
        groups={[
          [
            { name: texts.luckiest, value: (side) => formatNumber(packsOf(side)[0]) },
            { name: texts.typical, value: (side) => formatNumber(quantile(packsOf(side), 0.5)) },
          ],
          [{ name: texts.answer(percent), isMain: true, value: (side) => formatNumber(summaryOf(side).packs) }],
          [
            { name: texts.unluckiest, value: (side) => formatNumber(packsOf(side).at(-1)!) },
            { name: texts.mean, value: (side) => formatTenths(summaryOf(side).mean) },
            {
              name: texts.error,
              value: (side) => {
                const { low, high } = summaryOf(side);
                return texts.range(formatNumber(low), formatNumber(high));
              },
            },
          ],
        ]}
      />
    </Step>
  );
}

function PriceStep({ data, sides, settings, isNamed }: {
  data: Data;
  sides: AnsweredSide[];
  settings: Settings;
  isNamed: boolean;
}) {
  const { price: texts } = t.value.method;
  const { prices: { noPrice, unused }, currencyNames } = t.value;
  const currencies = settings.currencies.map((currency, i) => {
    const costOf = ({ state: { built, journal }, when, date }: AnsweredSide) => {
      if (!isCurrencyUsed(data, currency, date)) return unused[when];
      const reason = built.unpricedPacks[currency];
      if (reason !== null) return noPrice[when][reason];
      return journal ? formatMoney(journal.costs[i]!, currency) : PENDING;
    };
    const bundles = new Map(sides.map((side) =>
      [side, isCurrencyUsed(data, currency, side.date) ? bundleCounts(side.state.built, i, currency, side.state.journal) ?? [] : []]));
    const offers = new Map([...bundles.values()].flat().map(({ packs, price }) => [`${packs}:${price}`, { packs, price }]));
    const rows = [...offers.values()].sort((a, b) => b.packs - a.packs || b.price - a.price)
      .map(({ packs, price }): Row<AnsweredSide> => ({
        name: texts.times(packs, formatMoney(price, currency)),
        value: (side) => {
          const bundle = bundles.get(side)!.find((bundle) => bundle.packs === packs && bundle.price === price);
          // Without the currency there was nothing at all, and the row of the sum says so.
          if (!bundle) return isCurrencyUsed(data, currency, side.date) ? texts.notOffered : '';
          return bundle.times === null ? PENDING : `× ${formatNumber(bundle.times)}`;
        },
      }));
    return { name: currencyNames[currency], costOf, rows };
  });
  return (
    <Step
      title={texts.title}
      words={(
        <>
          <p>{texts.text}</p>
          {sides.some(({ state }) => state.built.fixed.length > 0) && <p>{texts.wholeSets}</p>}
        </>
      )}
    >
      <Ledger sides={sides} isNamed={isNamed} groups={[currencies.map(({ name, costOf }) => ({ name, value: costOf }))]} />
      {currencies.some(({ rows }) => rows.length > 0) && (
        <Disclosure summary={texts.bundles}>
          <Ledger
            sides={sides} isNamed={isNamed}
            groups={currencies.filter(({ rows }) => rows.length > 0)
              .map(({ name, costOf, rows }) => [{ name, isMain: true, value: costOf }, ...rows])}
          />
        </Disclosure>
      )}
    </Step>
  );
}

function LimitsStep({ sides, settings }: { sides: BuiltSide[]; settings: Settings }) {
  const { limits: texts } = t.value.method;
  const packsOf = ({ state }: BuiltSide) => state.built.request.packs;
  return (
    <Step
      title={texts.title}
      words={(
        <Facts
          sides={sides}
          facts={[
            [texts.rows, (side) => packsOf(side).some(({ content }) => content.kind === 'fixed')],
            [texts.equal, () => true],
            [texts.dust, () => settings.dust !== 'off'],
            [texts.reroll, (side) => settings.dust !== 'off' && hasRerolls(side, settings)],
            [texts.opened, (side) => packsOf(side).some(({ openedBefore }) => openedBefore > 0)],
            [texts.offers, () => true],
          ]}
        />
      )}
    />
  );
}

/** How long the button tells what it has done, in milliseconds. */
const NEWS_TIME = 2500;

function RepeatStep({ settings }: { settings: Settings }) {
  const { repeat: texts } = t.value.method;
  const [news, setNews] = useState<'copied' | 'refused' | null>(null);
  useEffect(() => {
    if (news === null) return;
    const timer = setTimeout(() => setNews(null), NEWS_TIME);
    return () => clearTimeout(timer);
  }, [news]);

  const collection = settings.collection ? ' --collection collection.json' : '';
  const commands = [
    `git clone ${REPOSITORY}.git`,
    'cd tavern-ledger',
    'npm ci',
    'npm run build:wasm',
    // The link has no quotes of its own.
    `node tools/calc.ts --link '${pageLink.value}'${collection}`,
  ].join('\n');
  const copy = () => navigator.clipboard.writeText(commands).then(() => setNews('copied'), () => setNews('refused'));
  const links = [
    [texts.install, `${REPOSITORY}#run-it-yourself`],
    [texts.engine, `${REPOSITORY}/tree/main/crates/engine/src`],
    [texts.checks, `${REPOSITORY}/blob/main/docs/checks/stage-1.md`],
  ];
  return (
    <Step
      title={texts.title}
      words={(
        <>
          <p>{texts.text}</p>
          <p>{texts.needs}</p>
          {settings.collection && <p>{texts.collection}</p>}
          <ul class="links">
            {links.map(([text, address]) => <li key={text}><a href={address} rel="noopener">{text}</a></li>)}
          </ul>
        </>
      )}
    >
      <pre class="commands" dir="ltr"><code>{commands}</code></pre>
      <Button onClick={copy}>
        <Icon name={news === 'copied' ? 'check' : 'link'} />
        {news === null ? texts.copy : news === 'copied' ? texts.copied : texts.notCopied}
      </Button>
      <span class="visually-hidden" aria-live="polite">
        {news === null ? '' : news === 'copied' ? texts.copied : texts.notCopied}
      </span>
    </Step>
  );
}

function cardName(rarity: Rarity, quality: Quality): string {
  const { cards } = t.value.method;
  return quality === 'signature' ? cards.signature : cards[quality][rarity];
}

function sum(numbers: number[]): number {
  return numbers.reduce((sum, number) => sum + number, 0);
}
