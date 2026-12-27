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
import './helper.css';

import { effect } from '@preact/signals';
import { type ComponentChildren, render } from 'preact';

import { setGameNames, t } from '../i18n/index.ts';
import { LOCALES } from '../i18n/locales.ts';
import { App } from './App.tsx';
import { WorkerPool } from './calc/pool.ts';
import { loadData, loadGameNames } from './data.ts';
import { Frame } from './Frame.tsx';
import { Failure } from './Note.tsx';
import { startAdvice } from './state/advice.ts';
import { openCollection } from './state/collection.ts';
import { loadFirstMessages } from './state/language.ts';
import { locale, theme } from './state/preferences.ts';
import { start } from './state/settings.ts';
import { EmptyTimeline } from './Timeline.tsx';

/** More threads than this give little and take a lot of memory. */
const MOST_THREADS = 8;

const root = document.getElementById('root')!;
effect(() => {
  document.documentElement.dataset.theme = theme.value;
});

async function openPage(pool: WorkerPool) {
  // Everything that does not depend on the language comes at the same time as the texts.
  const loading = loadData();
  // It waits for the texts, and until then nobody hears of a failure.
  loading.catch(() => {});
  await openTexts();
  const show = (answer: ComponentChildren) => render(<Frame timeline={<EmptyTimeline />} goal={null} answer={answer} />, root);
  show(<p role="status">{t.value.loading}</p>);
  try {
    // A player who changes the language now gets the names of that language with its texts.
    const language = locale.peek();
    const [data, names] = await Promise.all([loading, loadGameNames(language)]);
    setGameNames({ [language]: names });
    start(data, pool, openCollection());
    startAdvice(data, pool);
    render(<App data={data} />, root);
  } catch (error) {
    console.error(error);
    show(<Failure text={t.value.loadingFailed} onRetry={() => openPage(pool)} />);
  }
}

/** The first texts. Until they are here, the page has nothing but the words of `index.html`. */
async function openTexts() {
  try {
    await loadFirstMessages();
  } catch (error) {
    // Without any texts only the words of `index.html` can tell it.
    const failure = document.getElementById('no-texts')!;
    root.replaceChildren(failure);
    failure.hidden = false;
    failure.querySelector('button')!.onclick = () => location.reload();
    throw error;
  }
  if (!document.getElementById('no-program')) return;
  root.replaceChildren();
  effect(() => {
    document.documentElement.lang = locale.value;
    document.documentElement.dir = LOCALES[locale.value].dir;
    document.title = t.value.title;
  });
}

if (import.meta.env.DEV) {
  // An invented language for the checks of the look. The finished site does not have this file either.
  const kind = new URLSearchParams(location.search).get('pseudo');
  if (kind === 'rtl' || kind === 'long') (await import('../i18n/pseudo.ts')).disguiseEnglish(kind);
}
if (import.meta.env.DEV && location.hash === '#gallery') {
  // Only for the work on the controls. The finished site does not have this file.
  await openTexts();
  const { Gallery } = await import('./Gallery.tsx');
  render(<Gallery />, root);
} else {
  // Some browsers do not tell the number of processors.
  openPage(new WorkerPool(Math.min(navigator.hardwareConcurrency || 1, MOST_THREADS)));
}
