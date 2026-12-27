// The goal and the advice as the page keeps them.

import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { advice, isHelperOpen, retryAdvice, scope, startAdvice } from '../src/app/state/advice.ts';
import { news, recordPack, takeBack } from '../src/app/state/collection.ts';
import { addDeck, goalNews, isOnlyCards, takeBackGoal, undoCards, wantCard, wantMany } from '../src/app/state/goal.ts';
import { settings, start, update, updateGoal } from '../src/app/state/settings.ts';
import { cardsForGoals, goalCards, playset } from '../src/model/buildRequest.ts';
import type { Advice } from '../src/model/engine.ts';
import { today } from '../src/model/packRecord.ts';
import type { EngineRunner } from '../src/model/runner.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const stored = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, text: string) => stored.set(key, text),
    removeItem: (key: string) => stored.delete(key),
  },
  location: { origin: '', pathname: '/', search: '', hash: '' },
  addEventListener() {},
  history: { replaceState() {} },
});
mock.timers.enable({ apis: ['setTimeout'] });
const never = () => new Promise<never>(() => {});

/** The questions for advice that nobody has answered yet. */
let asked: { signal: AbortSignal; answer: PromiseWithResolvers<Advice> }[] = [];
const advise: EngineRunner['advise'] = (_request, _trials, _seed, signal) => {
  const answer = Promise.withResolvers<Advice>();
  asked.push({ signal: signal!, answer });
  return answer.promise;
};
const REACHED: Advice = { trials: 1, missingCopies: 0, dust: 0, craftCost: 0, isDust: true, isReached: true, prospects: [] };

start(data, { run: never, explain: never, advise });
startAdvice(data, { advise });

const icecrown = cardsForGoals(data, 'any', today(data)).filter(({ set }) => set === 'ICECROWN');
const wanted = () => goalCards(data, settings.value.goal, today(data));
// Through a function, or the type of the last comparison sticks to them.
const lastNews = () => goalNews.value;
const lastAdvice = () => advice.value;
const settle = async () => {
  mock.timers.tick(200);
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

test('single_cards_and_their_news', () => {
  updateGoal({ sets: [] });
  assert.ok(isOnlyCards(settings.value.goal));
  wantCard(data, icecrown[0].id, 1);
  assert.deepEqual([...wanted()], [[icecrown[0].id, 1]]);
  assert.equal(goalNews.value, null);

  const before = settings.value.goal;
  wantMany(data, icecrown, true, 'ICECROWN');
  assert.deepEqual(lastNews()?.news, { kind: 'all', cards: 'ICECROWN' });
  assert.equal([...wanted().values()].reduce((sum, copies) => sum + copies), icecrown.reduce((sum, card) => sum + playset(card), 0));
  takeBackGoal();
  assert.deepEqual(settings.value.goal, before);
  assert.equal(goalNews.value, null);

  // Any other change ends the way back.
  wantMany(data, icecrown, true, 'ICECROWN');
  updateGoal({ percent: 90 });
  assert.equal(goalNews.value, null);
  // Other settings are not the goal.
  undoCards();
  update({ dust: 'off' });
  assert.equal(lastNews()?.news.kind, 'undone');
  assert.equal(wanted().size, 0);
});

test('deck_goes_into_the_goal', () => {
  updateGoal({ sets: [], cards: {}, percent: 100 });
  assert.equal(addDeck(data, 'no deck'), false);
  assert.deepEqual([lastNews()?.news.kind, lastNews()?.before], ['not-deck', null]);
  assert.equal(addDeck(data, '### Deck\nAAECAf0EAA+KAckDqwTLBKsFtAWWBuwFwQjmDZYNwxbSF9gXlxkA\n#'), true);
  const { news } = lastNews()!;
  assert.ok(news.kind === 'deck' && news.cards > 0);
  assert.equal(wanted().size, news.cards);
  takeBackGoal();
  assert.equal(wanted().size, 0);
});

test('recorded_pack_and_the_way_back', () => {
  const pack = data.packs.find(({ id }) => id === 'icecrown')!;
  const drawn = [{ id: icecrown[0].id, quality: 'normal' as const }];
  update({ collection: null, extraPacks: [{ id: 'be', count: 1 }, { id: 'icecrown', count: 2 }] });
  recordPack(data, pack, drawn, { pack: 'Frozen Throne', copies: 1 });
  assert.deepEqual(settings.value.collection?.cards[icecrown[0].id], [1, 0, 0, 0]);
  assert.deepEqual(settings.value.extraPacks, [{ id: 'be', count: 1 }, { id: 'icecrown', count: 1 }]);
  assert.deepEqual(news.value, { kind: 'recorded', pack: 'Frozen Throne', copies: 1 });
  // The last one of its kind leaves the list, and comes back with the change.
  recordPack(data, pack, drawn, { pack: 'Frozen Throne', copies: 1 });
  assert.deepEqual(settings.value.extraPacks, [{ id: 'be', count: 1 }]);
  takeBack();
  assert.deepEqual(settings.value.extraPacks, [{ id: 'be', count: 1 }, { id: 'icecrown', count: 1 }]);
  assert.deepEqual(settings.value.collection?.cards[icecrown[0].id], [1, 0, 0, 0]);
  // A bought pack changes no list.
  update({ extraPacks: [] });
  recordPack(data, pack, drawn, { pack: 'Frozen Throne', copies: 1 });
  takeBack();
  assert.deepEqual(settings.value.extraPacks, []);
});

test('advice_follows_the_settings', async () => {
  asked = [];
  updateGoal({ sets: ['ICECROWN'], cards: {} });
  await settle();
  // The page has no first answer yet, and that one is more important.
  assert.equal(asked.length, 0);
  isHelperOpen.value = true;
  await settle();
  assert.equal(asked.length, 1);
  asked[0].answer.resolve(REACHED);
  await settle();
  assert.equal(advice.value?.advised?.kind, 'reached');
  assert.equal(advice.value?.settings, settings.value);

  // The large numbers are older than the last answer, and the page keeps the new one after the window has closed.
  isHelperOpen.value = false;
  await settle();
  assert.equal(asked.length, 1);
  assert.equal(advice.value?.settings, settings.value);
  update({ percentage: 1 } as object);
  isHelperOpen.value = true;
  isHelperOpen.value = false;
  await settle();
  assert.equal(asked.length, 2);
  asked.pop();
  isHelperOpen.value = true;

  // Two quick changes ask once, and a new change ends the question before.
  update({ dust: 'extras' });
  update({ dust: 'outside-goal' });
  await settle();
  assert.equal(asked.length, 2);
  scope.value = { currency: 'gold' };
  assert.equal(asked[1].signal.aborted, true);
  await settle();
  assert.ok(asked.length > 2);
  assert.equal(advice.value?.scope, 'settings');

  // After a failure the player can ask again.
  mock.method(console, 'error', () => {});
  scope.value = 'settings';
  asked = [];
  await settle();
  asked[0].answer.reject(new Error('no engine'));
  await settle();
  assert.equal(advice.value?.advised, null);
  retryAdvice();
  assert.equal(advice.value, null);
  asked[1].answer.resolve(REACHED);
  await settle();
  assert.equal(lastAdvice()!.advised!.kind, 'reached');
});
