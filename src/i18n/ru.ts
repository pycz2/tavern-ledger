// The Russian texts.

import type { Messages } from './en.ts';
import { plural } from './words.ts';

/** A number with the right form of a word: 1 пак, 2 пака, 5 паков. */
function count(number: number, one: string, few: string, many: string): string {
  return form(number, `# ${one}`, `# ${few}`, `# ${many}`);
}

function form(number: number, one: string, few: string, many: string): string {
  return plural('ru-RU', number, { one, few, many });
}

export const ru: Messages = {
  name: 'Tavern Ledger',
  title: 'Tavern Ledger: сколько паков Hearthstone вам нужно',

  purpose: 'Сколько паков нужно на коллекцию Hearthstone',

  loading: 'Загружаем данные игры…',
  loadingFailed: 'Данные игры не загрузились. Проверьте интернет и попробуйте ещё раз.',
  retry: 'Повторить',
  languageFailed: (language) => `Язык не загрузился: ${language}. Проверьте интернет и попробуйте ещё раз.`,
  comma: ', ',
  linkFlaws: 'Часть настроек из ссылки прочитать не удалось. Для них выбраны обычные значения.',

  skipToAnswer: 'Перейти к ответу',
  language: 'Язык',
  theme: 'Оформление',
  themes: { auto: 'Как в системе', light: 'День', dark: 'Вечер' },
  copyLink: 'Скопировать ссылку',
  linkCopied: 'Ссылка скопирована',
  linkNotCopied: 'Скопируйте ссылку из адресной строки',

  goalTitle: 'Что собрать',
  answerTitle: 'Сколько паков',
  openPack: 'Открыть пак',
  noNumber: 'нет ответа',

  version: 'Версия игры',
  then: 'Тогда',
  now: 'Сейчас',
  today: 'Сегодня',
  thenAndNow: 'Тогда и сейчас',
  rulesOfThen: 'по правилам того дня',
  rulesOfNow: 'по нынешним правилам',
  rulesOfBoth: 'с тех пор для этой цели ничего не изменилось',

  // Лента версий
  timeline: 'Лента версий',
  earlier: 'Раньше',
  later: 'Позже',
  miniSet: (set) => `мини-набор: ${set}`,
  rotation: 'ротация',
  newRules: 'новые правила',
  setChanges: (sets) => `изменения: ${sets}`,

  // Левая страница
  sets: 'Наборы',
  setChoices: { all: 'Все', standard: 'Стандарт', chosen: 'Выбрать' },
  standardSince: (date) => `Появился ${date}`,
  wholeYear: (year) => `Весь ${year}`,
  rarities: 'Редкости',
  rarityNames: { common: 'Обычные', rare: 'Редкие', epic: 'Эпические', legendary: 'Легендарные' },
  classes: 'Классы',
  allClasses: 'Все классы',
  notYet: 'в этой версии ещё нет',
  nothingToCollect: 'в этой версии собирать нечего',
  copies: 'Копии',
  qualities: { any: 'Любые', golden: 'Золотые', signature: 'Особые' },
  qualityHints: {
    any: 'Подходит любая копия: простая, золотая или особая',
    golden: 'Считаются только золотые копии',
    signature: 'Такая копия есть только у некоторых легендарных карт',
  },
  signaturesSince: (date) => `Появились ${date}`,
  share: 'Какую часть',
  shareText: (percent) => `${percent} всех копий`,
  keepOne: 'Хотя бы один вариант нужно оставить.',

  packsTitle: 'Какие паки открывать',
  mainPack: 'Основной вид',
  packsFrom: (packs, date) => `${packs} (с ${date})`,
  // Дата кончается на «г.», и эта точка закрывает предложение.
  packsNotYet: (date) => `Эти паки доступны с ${date} Для «Тогда» ответа не будет.`,
  packClass: 'Класс',
  extraPacks: 'Паки, которые уже есть',
  extraPacksHint: 'Их открывают первыми, в цену они не входят.',
  pack: 'Пак',
  packCount: 'Сколько',
  addPacks: 'Добавить паки',
  removePacks: (pack) => `Убрать: ${pack}`,

  dustTitle: 'Пыль и покупки',
  dust: 'Что распылять',
  dustModes: {
    off: 'Ничего',
    extras: 'Лишние копии',
    'extras-and-premium': 'Лишние, золотые и особые копии',
    'outside-goal': 'Всё, что не нужно для цели',
  },
  dustHints: {
    off: 'Создавать карты тоже не будем',
    extras: 'Больше двух одинаковых карт или больше одной легендарной',
    'extras-and-premium': 'Все золотые и особые, если вы собираете не их',
    'outside-goal': 'Ещё и карты других наборов, редкостей и классов',
  },
  buyAdventures: 'Покупать приключения',
  buyAdventuresHint: 'Их карты не выпадают из паков',
  buyMiniSets: 'Покупать мини-наборы',
  buyMiniSetsHint: 'Иначе их карты должны выпасть из паков',
  countCore: 'Засчитывать копии из набора Core',
  countCoreHint: 'Этот набор есть у всех бесплатно',
  currencies: 'В чём показать цены',
  reset: 'Вернуть обычные настройки',
  currencyNames: { gold: 'Золото', runestones: 'Руны', USD: 'Доллары США', EUR: 'Евро', GBP: 'Фунты' },

  calculating: 'Считаем…',
  recalculating: 'Пересчитываем…',
  refining: 'Это первый ответ. Считаем точнее…',
  failed: 'Расчёт не получился. Проверьте интернет и попробуйте ещё раз. Если не поможет, откройте сайт в другом браузере.',
  failedShort: 'Расчёт не получился',

  packs: (number) => count(number, 'пак', 'пака', 'паков'),
  packsWord: (number) => form(number, 'пак', 'пака', 'паков'),
  enough: (percent) => `хватит с вероятностью ${percent}`,
  trials: (number) => `посчитано за ${count(number, 'попытку', 'попытки', 'попыток')}`,
  emptyGoal: 'В этой версии нет карт, которые подходят для вашей цели.',

  answer: {
    average: (packs) => `в среднем ${packs}`,
    error: (low, high) => `погрешность: от ${low} до ${high}`,
    smallError: 'погрешность меньше одного пака',
    nothingToBuy: 'паки покупать не нужно',
    wholeSetsAreEnough: 'В целых наборах уже есть все карты.',
    onlyDust: 'Карт, которых вам не хватает, в этих паках нет. Они дают только пыль.',
    ready: (answers) => `Ответ готов. ${answers}`,
    emptyGoal: 'Цель пустая.',
  },
  chart: {
    title: 'Сколько зависит от удачи',
    label: 'График: сколько паков нужно игрокам. Числа есть в таблице под ним.',
    explanation: 'Чем выше столбец, тем большему числу игроков нужно столько паков.',
    within: (packs, share) => `За ${packs} цель собрана у ${share} игроков.`,
    withinBoth: (packs, then, now) => `За ${packs} цель собрана у ${then} игроков тогда и у ${now} сейчас.`,
    probability: 'Вероятность',
    table: 'То же в таблице',
  },
  trouble: {
    filters: {
      sets: { reason: (names) => `В цели только карты этих наборов: ${names}.`, none: 'В цели нет ни одного набора.', fix: 'Все наборы' },
      classes: { reason: (names) => `В цели только карты этих классов: ${names}.`, none: 'В цели нет ни одного класса.', fix: 'Все классы' },
      rarities: { reason: 'Среди выбранных редкостей таких карт нет.', none: 'В цели нет ни одной редкости.', fix: 'Все редкости' },
      quality: {
        golden: 'В цели считаются только золотые копии.', signature: 'В цели считаются только особые копии.', fix: 'Любые копии',
      },
    },
    wholeGoal: 'Все карты этой версии',
    fixTogether: (first, last) => `${first} и ${last}`,
    packs: {
      then: {
        'not-sold': (packs) => `Тогда магазин не продавал такие паки: ${packs}.`,
        'not-there': (packs) => `Тогда таких паков ещё не было: ${packs}.`,
      },
      now: {
        'not-sold': (packs) => `Сейчас магазин не продаёт такие паки: ${packs}.`,
        'not-there': (packs) => `Сейчас таких паков нет: ${packs}.`,
      },
    },
    added: {
      then: (packs) => `Вы добавили паки, которых тогда ещё не было: ${packs}.`,
      now: (packs) => `Вы добавили паки, которых сейчас нет: ${packs}.`,
    },
    removePacks: 'Убрать эти паки',
    openPacks: (packs) => `Открывать ${packs}`,
    unreachable: (copies) => `С выбранными паками цели не достичь: не хватит ${count(copies, 'копии', 'копий', 'копий')}.`,
    neitherPacksNorDust: (copies) => {
      const them = copies === 1 ? 'её' : 'их';
      return `В этих паках ${them} нет, а создать ${them} нельзя.`;
    },
    dustIsOff: (copies) => `В этих паках ${copies === 1 ? 'её' : 'их'} нет, а пыль выключена.`,
    signature: (copies) => (copies === 1
      ? 'В этих паках её нет, а создать особую копию нельзя.' : 'В этих паках их нет, а создать особые копии нельзя.'),
    cards: 'Не достать:',
    moreCards: (number) => `ещё ${count(number, 'карта', 'карты', 'карт')}`,
    cardNamesFailed: 'Названия карт не загрузились.',
    otherPacks: (packs, copies) =>
      `${copies === 1 ? 'Её' : 'Их'} можно найти в других паках (${packs}), но там нет других карт из цели.`,
    useDust: 'Распылять лишние копии',
    collectLess: (percent) => `Собирать ${percent}`,
  },
  prices: {
    title: 'Цена',
    note: (percent) => `Каждой суммы хватит с вероятностью ${percent}.`,
    packs: 'паки',
    wholeSets: 'целые наборы',
    noPrice: {
      then: { 'not-sold': 'не продавали', unknown: 'нет данных' },
      now: { 'not-sold': 'не продаётся', unknown: 'нет данных' },
    },
    unused: { then: 'не было', now: 'не используются' },
    withoutWholeSets: 'Без целых наборов',
    packsNeeded: 'Паки',
    impossible: 'цели не достичь',
    skipWholeSets: 'Не покупать целые наборы',
  },
  packTypes: {
    expansion: 'паки дополнений',
    standard: 'стандартные паки',
    wild: 'вольные паки',
    class: 'паки классов',
    year: 'паки года',
    golden: 'золотые паки',
    'golden-standard': 'золотые стандартные паки',
    'golden-wild': 'золотые вольные паки',
    signature: 'паки с особыми картами',
    'catch-up': 'паки для догоняющих',
  },
  packNames: {
    golden: (name) => `${name}, золотой пак`,
    signature: (name) => `${name}, особый пак`,
    standard: 'Стандартный пак',
    wild: 'Вольный пак',
    'golden-standard': 'Золотой стандартный пак',
    'golden-wild': 'Золотой вольный пак',
    class: (name) => `Пак класса: ${name}`,
    'catch-up': (name) => `Пак для догоняющих: ${name}`,
    // The names of the raptor and the scarab are from the game.
    years: {
      dragon: 'Год Дракона',
      phoenix: 'Год Феникса',
      pegasus: 'Год Пегаса',
      raptor: 'Год Ящера',
      scarab: 'Год Скарабея',
    },
  },
  plan: {
    title: 'План',
    explanation: 'Сколько паков каждого вида нужно купить в среднем.',
    lessThan: (packs) => `меньше ${packs}`,
    more: (number) => `ещё ${count(number, 'вид паков', 'вида паков', 'видов паков')}`,
  },
  wholeSets: {
    title: 'Целые наборы',
    note: 'В цене выше они уже учтены.',
    set: 'Набор',
    kinds: { adventure: 'Приключения', 'mini-set': 'Мини-наборы' },
    more: (number) => `ещё ${count(number, 'набор', 'набора', 'наборов')}`,
  },
  sources: {
    title: 'Откуда эти цифры',
    method: (trials) => `Программа по правилам игры открывает паки один за другим, пока цель не собрана. Так она делает ${trials} раз, потому что удача каждый раз разная. Числа всё равно приблизительные: попыток не бесконечно много, а часть шансов, цен и дат известна только примерно.`,
    estimated: 'Что известно только примерно',
    known: 'Даты и правила',
    version: (date) => `Версия игры от ${date}`,
    rules: (date) => `Правила паков с ${date}`,
    pages: (number) => count(number, 'страница', 'страницы', 'страниц'),
    estimates: {
      pityCurve: 'Как растёт шанс эпической или легендарной карты с каждым паком без неё',
      version: (date) => `День выхода версии от ${date} и её изменения`,
      rules: (date) => `День, с которого действуют правила паков от ${date}`,
      drops: (date, packs) => `Шансы карт с ${date}: ${packs}`,
      dropTables: { normal: 'обычные паки', 'golden-expansion': 'золотые паки дополнений' },
      pack: (name) => `Когда можно было получить эти паки: ${name}`,
      signature: 'Какие особые карты бывают в паках и с какого дня',
      price: (inCurrency, item) => `Цена ${inCurrency}: ${item}`,
      inCurrency: { gold: 'в золоте', runestones: 'в рунах', USD: 'в долларах США', EUR: 'в евро', GBP: 'в фунтах' },
      wholeSets: { adventure: 'приключения', 'mini-set': 'мини-наборы' },
    },
  },

  about: 'Tavern Ledger делают игроки, к Blizzard он отношения не имеет. Товарный знак Hearthstone, названия карт и наборов принадлежат Blizzard Entertainment.',
  reportNumber: 'Сообщить о неверной цифре',
  reportNumberTitle: 'Неверная цифра: ',
  reportNumberBody: (link) => `Страница: ${link}\n\nКакая цифра неверна:\n\nКакой она должна быть и откуда это известно:\n`,
  reportTranslation: 'Сообщить об ошибке в переводе',
  reportTranslationTitle: (language) => `Ошибка в переводе (${language}): `,
  reportTranslationBody: 'Текст на странице:\n\nКак должно быть:\n',
  sourceCode: 'Исходный код',
  dataSources: 'Откуда взяты данные',
};
