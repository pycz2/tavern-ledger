// How many packs a goal takes, from the command line: `node tools/calc.ts --help`.

import { fileURLToPath } from 'node:url';

import { buildRequest } from '../src/model/buildRequest.ts';
import { summarize } from '../src/model/summary.ts';
import { help, OptionError, type Options, parseOptions } from './calc/options.ts';
import {
  count, describeAnswer, describeError, describeEstimates, describeMissingPacks, describeSettings, heading,
} from './calc/report.ts';
import { EngineThreads, isEngineBuilt } from './calc/threads.ts';
import { loadData } from './data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));

function readOptions(): Options | null {
  try {
    return parseOptions(process.argv.slice(2), data);
  } catch (error) {
    if (error instanceof OptionError) fail(error.message);
    throw error;
  }
}

/** Shows a message without a stack trace and ends the command. */
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function calculate({ settings, confidence, trials, seed, threads }: Options) {
  const results = (['then', 'now'] as const).map((when) => ({ when, built: buildRequest(data, settings, when) }));
  if (results.some(({ built }) => 'kind' in built && built.kind === 'empty-goal')) {
    fail('В этой версии игры нет ни одной карты, которая подходит под все условия.');
  }
  if (!isEngineBuilt()) fail('Программа расчёта ещё не собрана. Сначала выполните команду: npm run build:wasm');

  console.log(describeSettings(data, settings));
  const engine = new EngineThreads(threads);
  const start = performance.now();
  for (const { when, built } of results) {
    console.log(`\n${heading(settings, when)}`);
    if ('kind' in built) {
      console.log(describeMissingPacks(data, settings, when));
      continue;
    }
    const answer = await engine.run(built.request, trials, seed);
    console.log('kind' in answer
      ? describeError(answer)
      : describeAnswer(data, settings, when, built, summarize(answer, confidence / 100), confidence));
  }
  const seconds = (performance.now() - start) / 1000;
  await engine.close();

  const estimates = results.flatMap(({ when, built }) => ('kind' in built ? [] : [{ when, keys: built.estimates }]));
  console.log(`\n${describeEstimates(data, settings, estimates)}`);
  console.log(`\nРасчёт: ${count(trials, 'попытка', 'попытки', 'попыток')} для каждого ответа, `
    + `${count(threads, 'поток', 'потока', 'потоков')}, ${seconds.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} с`);
}

const options = readOptions();
if (options) await calculate(options);
else console.log(help(data));
