// The Russian texts.

import type { Messages } from './en.ts';

const numbers = new Intl.NumberFormat('ru-RU');
const plurals = new Intl.PluralRules('ru-RU');

/** A number with the right form of a word: 1 пак, 2 пака, 5 паков. */
function count(number: number, one: string, few: string, many: string): string {
  const form = plurals.select(number);
  return `${numbers.format(number)} ${form === 'one' ? one : form === 'few' ? few : many}`;
}

export const ru: Messages = {
  name: 'Tavern Ledger',
  title: 'Tavern Ledger: сколько паков Hearthstone вам нужно',

  loading: 'Загружаем данные игры…',
  loadingFailed: 'Данные игры не загрузились. Проверьте интернет и попробуйте ещё раз.',
  retry: 'Повторить',
  linkFlaws: 'Часть настроек из ссылки прочитать не удалось. Для них выбраны обычные значения.',

  version: 'Версия игры',
  then: 'Тогда',
  now: 'Сейчас',
  today: 'Сегодня',
  thenAndNow: 'Тогда и сейчас',

  calculating: 'Считаем…',
  recalculating: 'Пересчитываем…',
  refining: 'Это первый ответ. Считаем точнее…',
  done: 'Ответ готов.',
  failed: 'Расчёт не получился. Проверьте интернет и попробуйте ещё раз.',

  packs: (number) => count(number, 'пак', 'пака', 'паков'),
  enough: (percent) => `хватит с вероятностью ${percent}%`,
  trials: (number) => `посчитано за ${count(number, 'попытку', 'попытки', 'попыток')}`,
  emptyGoal: 'В этой версии нет карт, которые подходят для вашей цели.',
  missingPacks: 'Таких паков нет.',
  unreachable: (copies) => `Этой цели не достичь: ${count(copies, 'копию', 'копии', 'копий')} взять неоткуда.`,
};
