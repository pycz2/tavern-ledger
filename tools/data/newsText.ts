// The text of the pull request with new cards. The owner reads it, so it is in Russian.
//
// Names of cards and sets come from outside. They stand only in code marks, where GitHub shows them as they are.

import type { Patch } from './fetch.ts';
import type { News, Records } from './draft.ts';
import { cleanName } from './names.ts';

export interface Report {
  patch: Patch;
  news: News;
  records: Records;
  /** Why the files with the cards could not be built. */
  problems: string[];
  /** Names of the sets, as far as the game has them. */
  setNames: Record<string, string>;
}

/** GitHub accepts 65536 characters. One list never takes more than a part of them. */
const MOST_CARDS = 400;
const MOST_PROBLEMS = 40;

const CHANGES = { set: 'другой набор', rarity: 'другая редкость', classes: 'другие классы' };
const REASONS = { set: 'карты набора', 'mini-set': 'мини-набор', rotation: 'ротация', rules: 'правила' };

export function newsText(report: Report): string {
  const { patch, problems } = report;
  const day = patch.estimate
    ? `Дня выхода на вики ещё нет, поэтому записан день проверки, ${dateText(patch.date)}`
    : `Она вышла ${dateText(patch.date)}`;
  return [
    `Ежедневная проверка нашла новую сборку игры, ${code(patch.patch)}. ${day}.`,
    ...problems.length > 0 ? [problemsText(problems)] : [],
    `## Что изменилось в игре\n\n${newsList(report)}`,
    ...recordsText(report),
    `## Что проверить\n\n${checks(report).map((check) => `- [ ] ${check}`).join('\n')}`,
    'Порядок действий описан в `docs/new-cards.md`.',
  ].join('\n\n') + '\n';
}

function problemsText(problems: string[]): string {
  const shown = problems.slice(0, MOST_PROBLEMS).map((problem) => `- ${code(problem)}`);
  if (problems.length > shown.length) shown.push(`- и ещё ${problems.length - shown.length}`);
  return '## Данные собрать не удалось\n\n' +
    'Здесь только черновики записей, файлы с картами остались прежними. Программа сообщила:\n\n' + shown.join('\n');
}

function newsList({ news, setNames }: Report): string {
  const { newSets, newCards, changedCards, goneCards } = news;
  const lists = [
    ...newSets.map((set) => `- Новый набор ${setText(set, setNames)}`),
    ...newCards.length > 0 ? [`- Новых карт: ${newCards.length}`] : [],
    ...changedCards.length > 0 ? [`- Изменений у прежних карт: ${changedCards.length}`] : [],
    ...goneCards.length > 0 ? [`- Пропало карт: ${goneCards.length}. Их номера: ${cut(goneCards.map(String))}`] : [],
  ];
  if (lists.length === 0) return 'Новых карт нет. Уточнились сведения о прежних: их копии, места в базовом наборе или названия.';

  const bySet = [...Map.groupBy(newCards, ({ set }) => set)]
    .map(([set, cards]) => `${setText(set, setNames)}, ${cards.length}: ${cut(cards.map(({ name }) => code(name)), newCards.length)}`);
  const changed = changedCards.map(({ name, what, set }) => `${code(name)} из ${code(set)}: ${CHANGES[what]}`);
  return [
    lists.join('\n'),
    ...bySet.length > 0 ? [details('Список новых карт', bySet)] : [],
    ...changed.length > 0 ? [details('Список изменений', [cut(changed, changed.length, '; ')])] : [],
  ].join('\n\n');
}

function recordsText({ records }: Report): string[] {
  const { versions, sets, packs } = records;
  const lists = [
    ...versions.map(({ date, reasons, sets }) =>
      `- ${code('timeline.json')}: версия ${code(date)}, ${reasons.map((reason) => REASONS[reason]).join(' и ')}, ${sets.map(code).join(', ')}`),
    ...sets.map(({ id, released, miniSetReleased }) => `- ${code('sets.json')}: набор ${code(id)}, выход ${code(released)}` +
      (miniSetReleased ? `, мини-набор ${code(miniSetReleased)}` : '')),
    ...packs.map(({ id }) => `- ${code('packs.json')}: пак ${code(id)}`),
  ];
  if (lists.length === 0) return [];
  return ['## Что программа записала от себя\n\nЭто предположения, все они помечены как оценка.\n\n' + lists.join('\n')];
}

function checks({ patch, news, records, problems }: Report): string[] {
  const { versions, sets } = records;
  const added = news.newSets.length > 0;
  const miniSet = versions.some(({ reasons }) => reasons.includes('mini-set'));
  const marked = new Set(news.newCards.filter(({ mini }) => mini).map(({ set }) => set));
  const unmarked = news.newCards.filter(({ set, mini }) => !mini && marked.has(set) && !news.newSets.includes(set));
  const list = [
    ...problems.length > 0 ? ['Причину, по которой данные не собрались.'] : [],
    ...versions.length > 0
      ? [`Дату выхода. Сейчас стоит день ${patch.estimate ? 'проверки' : 'сборки'}.` + (added
        ? ' Дополнение обычно выходит через неделю после сборки, а две-четыре его карты появляются в игре ещё за месяц.'
        : '')]
      : [],
    ...added
      ? [
        'Вид набора, поле `kind`. Программа считает любой новый набор дополнением со своими паками.',
        'Паки. Программа записала обычный и золотой. Пак года, его золотую версию и Catch-Up добавьте сами, если они появились.',
        'Ротацию. Если с набором начался новый год, старым наборам нужна дата в `standardUntil`, а версии причина `rotation`.',
      ]
      : [],
    ...miniSet
      ? ['Цены мини-набора в `data/prices.json`. Пока записи нет, калькулятор считает, что мини-набор не продаётся, а `npm test` не проходит.']
      : [],
    ...miniSet && unmarked.length > 0
      ? [`Карты без пометки мини-набора: ${cut(unmarked.map(({ name }) => code(name)))}. Если они оттуда, добавьте их в ` +
        '`MINI_SET_CORRECTIONS` в `tools/data/corrections.ts`.']
      : [],
    ...added ? ['Цены паков в `data/prices.json`, если они изменились вместе с выходом набора.'] : [],
    ...versions.length > 0 && !added && !miniSet
      ? ['Нужна ли новая версия. Карты добавились в старые наборы или ушли из них. Это бывает и ошибкой в данных игры, ' +
        'тогда её место в `tools/data/corrections.ts`.']
      : [],
    ...news.goneCards.length > 0 ? ['Пропавшие карты: убрали их из игры или только из этой сборки.'] : [],
    ...sets.length > 0 ? ['Ссылки в `source`: вместо списка обновлений поставьте страницу набора.'] : [],
  ];
  return list.length > 0 ? list : ['Список карт. Если он похож на правду, запрос можно принять.'];
}

function details(title: string, paragraphs: string[]): string {
  return `<details>\n<summary>${title}</summary>\n\n${paragraphs.join('\n\n')}\n\n</details>`;
}

/** Joins texts. `all` is the length of all lists that share the limit with this one. */
function cut(texts: string[], all = texts.length, separator = ', '): string {
  const most = all <= MOST_CARDS ? texts.length : Math.ceil(MOST_CARDS * texts.length / all);
  const rest = texts.length - most;
  return texts.slice(0, most).join(separator) + (rest > 0 ? ` и ещё ${rest}` : '');
}

function setText(set: string, names: Record<string, string>): string {
  return names[set] ? `${code(names[set])} (${code(set)})` : code(set);
}

/** A text from outside as plain characters: no links, no mentions and no pictures. */
function code(text: string): string {
  return `\`${cleanName(text).replaceAll('`', "'") || '?'}\``;
}

function dateText(date: string): string {
  return new Intl.DateTimeFormat('ru', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date)).replace(/ г\.$/, ' года');
}
