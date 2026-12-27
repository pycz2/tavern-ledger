// The Russian texts.

import type { Messages } from './en.ts';

const numbers = new Intl.NumberFormat('ru-RU');
const plurals = new Intl.PluralRules('ru-RU');

/** A number with the right form of a word: 1 пак, 2 пака, 5 паков. */
function count(number: number, one: string, few: string, many: string): string {
  return `${numbers.format(number)} ${form(number, one, few, many)}`;
}

function form(number: number, one: string, few: string, many: string): string {
  const rule = plurals.select(number);
  return rule === 'one' ? one : rule === 'few' ? few : many;
}

export const ru: Messages = {
  name: 'Tavern Ledger',
  title: 'Tavern Ledger: сколько паков Hearthstone вам нужно',

  purpose: 'Сколько паков нужно на коллекцию Hearthstone',

  loading: 'Загружаем данные игры…',
  loadingFailed: 'Данные игры не загрузились. Проверьте интернет и попробуйте ещё раз.',
  retry: 'Повторить',
  linkFlaws: 'Часть настроек из ссылки прочитать не удалось. Для них выбраны обычные значения.',

  skipToAnswer: 'Перейти к ответу',
  language: 'Язык',
  theme: 'Оформление',
  themes: { auto: 'Как в системе', light: 'День', dark: 'Вечер' },
  copyLink: 'Скопировать ссылку',
  linkCopied: 'Ссылка скопирована',
  linkNotCopied: 'Скопируйте её из адресной строки',

  goalTitle: 'Что собрать',
  answerTitle: 'Сколько паков',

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
    any: 'Золотая копия считается как обычная',
    golden: 'Считаются только золотые копии',
    signature: 'Такая копия есть только у некоторых легендарных карт',
  },
  signaturesSince: (date) => `Появились ${date}`,
  share: 'Какую часть',
  shareText: (percent) => `${percent}% всех копий`,

  packsTitle: 'Какие паки открывать',
  mainPack: 'Основной вид',
  packTypes: {
    expansion: 'Паки дополнений',
    standard: 'Стандартные паки',
    wild: 'Вольные паки',
    class: 'Паки одного класса',
    year: 'Паки года',
    golden: 'Золотые паки',
    'golden-standard': 'Золотые стандартные паки',
    'golden-wild': 'Золотые вольные паки',
    signature: 'Паки с особыми картами',
    'catch-up': 'Паки Catch-Up',
  },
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
  currencyNames: { gold: 'Золото', runestones: 'Руны', USD: 'Доллары США', EUR: 'Евро', GBP: 'Фунты' },

  calculating: 'Считаем…',
  recalculating: 'Пересчитываем…',
  refining: 'Это первый ответ. Считаем точнее…',
  done: 'Ответ готов.',
  failed: 'Расчёт не получился. Проверьте интернет и попробуйте ещё раз.',

  packs: (number) => count(number, 'пак', 'пака', 'паков'),
  packsWord: (number) => form(number, 'пак', 'пака', 'паков'),
  enough: (percent) => `хватит с вероятностью ${percent}%`,
  trials: (number) => `посчитано за ${count(number, 'попытку', 'попытки', 'попыток')}`,
  emptyGoal: 'В этой версии нет карт, которые подходят для вашей цели.',
  missingPacks: 'Таких паков нет.',
  unreachable: (copies) => `Этой цели не достичь: ${count(copies, 'копию', 'копии', 'копий')} взять неоткуда.`,

  about: 'Tavern Ledger делают игроки, к Blizzard он отношения не имеет. Товарный знак Hearthstone, названия карт и наборов принадлежат Blizzard Entertainment.',
  reportNumber: 'Сообщить о неверной цифре',
  reportNumberTitle: 'Неверная цифра: ',
  reportNumberBody: (link) => `Страница: ${link}\n\nКакая цифра неверна:\n\nКакой она должна быть и откуда это известно:\n`,
  reportTranslation: 'Сообщить об ошибке в переводе',
  reportTranslationTitle: 'Ошибка в переводе (русский): ',
  reportTranslationBody: 'Текст на странице:\n\nКак должно быть:\n',
  sourceCode: 'Исходный код',
  dataSources: 'Откуда взяты данные',
};
