// Downloads what the page needs, then draws it.

import './styles/tokens.css';
import './styles/base.css';
import './ui/ui.css';
import './frame.css';
import './pack.css';
import './timeline.css';
import './forms.css';
import './result.css';
import './distribution.css';
import './details.css';
import './collection.css';

import { effect } from '@preact/signals';
import { type ComponentChildren, render } from 'preact';

import { setGameNames, t } from '../i18n/index.ts';
import { App } from './App.tsx';
import { WorkerPool } from './calc/pool.ts';
import { loadData, loadGameNames } from './data.ts';
import { Frame } from './Frame.tsx';
import { Failure } from './Note.tsx';
import { openCollection } from './state/collection.ts';
import { locale, theme } from './state/preferences.ts';
import { start } from './state/settings.ts';
import { EmptyTimeline } from './Timeline.tsx';

/** More threads than this give little and take a lot of memory. */
const MOST_THREADS = 8;

const root = document.getElementById('root')!;
// The words for a browser that cannot run this.
root.replaceChildren();

effect(() => {
  document.documentElement.lang = locale.value;
  document.title = t.value.title;
});
effect(() => {
  document.documentElement.dataset.theme = theme.value;
});

async function openPage(pool: WorkerPool) {
  const show = (answer: ComponentChildren) => render(<Frame timeline={<EmptyTimeline />} goal={null} answer={answer} />, root);
  show(<p role="status">{t.value.loading}</p>);
  try {
    const [data, names] = await Promise.all([loadData(), loadGameNames()]);
    setGameNames(names);
    start(data, pool, openCollection());
    render(<App data={data} />, root);
  } catch (error) {
    console.error(error);
    show(<Failure text={t.value.loadingFailed} onRetry={() => openPage(pool)} />);
  }
}

if (import.meta.env.DEV && location.hash === '#gallery') {
  // Only for the work on the controls. The finished site does not have this file.
  const { Gallery } = await import('./Gallery.tsx');
  render(<Gallery />, root);
} else {
  // Some browsers do not tell the number of processors.
  openPage(new WorkerPool(Math.min(navigator.hardwareConcurrency || 1, MOST_THREADS)));
}
