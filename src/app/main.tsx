// Downloads what the page needs, then draws it.

import { effect } from '@preact/signals';
import { render } from 'preact';

import { setGameNames, t } from '../i18n/index.ts';
import { App, Failure } from './App.tsx';
import { WorkerPool } from './calc/pool.ts';
import { loadData, loadGameNames } from './data.ts';
import { locale } from './state/preferences.ts';
import { start } from './state/settings.ts';

/** More threads than this give little and take a lot of memory. */
const MOST_THREADS = 8;

const root = document.getElementById('root')!;
// Some browsers do not tell the number of processors.
const pool = new WorkerPool(Math.min(navigator.hardwareConcurrency || 1, MOST_THREADS));

effect(() => {
  document.documentElement.lang = locale.value;
  document.title = t.value.title;
});

async function openPage() {
  render(<p role="status">{t.value.loading}</p>, root);
  try {
    const [data, names] = await Promise.all([loadData(), loadGameNames()]);
    setGameNames(names);
    start(data, pool);
    render(<App data={data} />, root);
  } catch (error) {
    console.error(error);
    render(<Failure text={t.value.loadingFailed} onRetry={openPage} />, root);
  }
}

openPage();
