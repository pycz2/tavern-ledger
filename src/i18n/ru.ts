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
