// The words of the gallery in `src/app/Gallery.tsx`. The finished site does not have them.

import type { Locale } from '../app/state/preferences.ts';

const en = {
  rarities: 'Rarities',
  common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary',
  classes: 'Classes',
  allClasses: 'All classes',
  classNames: ['Death Knight', 'Demon Hunter', 'Druid', 'Hunter', 'Mage', 'Paladin', 'Priest', 'Neutral'],
  notYet: 'not in this version yet',
  sets: 'Sets',
  allSets: 'All', standard: 'Standard', chosen: 'Choose',
  copies: 'Copies',
  any: 'Any', anyHint: 'A golden copy counts as a usual one',
  golden: 'Golden', goldenHint: 'Only golden copies count',
  signature: 'Signature', signatureReason: 'They came on December 6, 2022',
  adventures: 'Buy adventures', adventuresHint: 'Their cards do not come from packs',
  miniSets: 'Buy mini-sets',
  share: 'How much of it', shareText: (percent: number) => `${percent}% of all copies`,
  extra: 'Packs you already have',
  mainPack: 'Packs to buy',
  packs: ['Expansion packs', 'Golden packs', 'Standard packs', 'Packs of one class'],
  add: 'Add packs', reset: 'Start again', unavailable: 'Not possible now',
  more: 'Seven more packs',
  moreText: 'The rest of the plan stands here when somebody opens it, and every line of it is on a line of the page.',
  plan: 'Plan by set',
  planText: 'The sheet under the ledger is one more piece of the same paper. The plan and the sources stand on it.',
};

const ru: typeof en = {
  rarities: 'Редкости',
  common: 'Обычные', rare: 'Редкие', epic: 'Эпические', legendary: 'Легендарные',
  classes: 'Классы',
  allClasses: 'Все классы',
  classNames: ['Рыцарь смерти', 'Охотник на демонов', 'Друид', 'Охотник', 'Маг', 'Паладин', 'Жрец', 'Нейтральные'],
  notYet: 'в этой версии ещё нет',
  sets: 'Наборы',
  allSets: 'Все', standard: 'Стандарт', chosen: 'Выбрать',
  copies: 'Копии',
  any: 'Любые', anyHint: 'Золотая копия считается как обычная',
  golden: 'Золотые', goldenHint: 'Считаются только золотые копии',
  signature: 'Особые', signatureReason: 'Появились 6 декабря 2022 года',
  adventures: 'Покупать приключения', adventuresHint: 'Их карты не выпадают из паков',
  miniSets: 'Покупать мини-наборы',
  share: 'Какую часть', shareText: (percent) => `${percent}% всех копий`,
  extra: 'Паки, которые уже есть',
  mainPack: 'Какие паки покупать',
  packs: ['Паки дополнений', 'Золотые паки', 'Стандартные паки', 'Паки одного класса'],
  add: 'Добавить паки', reset: 'Начать заново', unavailable: 'Сейчас нельзя',
  more: 'Ещё семь паков',
  moreText: 'Здесь стоит остаток плана, когда его откроют, и каждая его строка попадает на линию страницы.',
  plan: 'План по наборам',
  planText: 'Лист под книгой из той же бумаги. На нём стоят план и источники.',
};

export const GALLERY_TEXTS: Record<Locale, typeof en> = { en, ru };
