// The name of the site and what belongs to the whole page: language, theme and the link.

import { useEffect, useId, useState } from 'preact/hooks';

import seal from '../assets/seal.webp';
import { LANGUAGES, t } from '../i18n/index.ts';
import { type Locale, locale, type Theme, theme } from './state/preferences.ts';
import { pageLink } from './state/settings.ts';
import { Button } from './ui/Button.tsx';
import { Icon, type IconName } from './ui/Icon.tsx';
import { Select } from './ui/Select.tsx';

/** For so many milliseconds the button says what it has done. */
const NEWS_TIME = 2500;

const THEMES: { value: Theme; icon: IconName }[] = [
  { value: 'auto', icon: 'half' }, { value: 'light', icon: 'sun' }, { value: 'dark', icon: 'moon' },
];
const LOCALES = (Object.keys(LANGUAGES) as Locale[]).map((value) => ({ value, label: LANGUAGES[value] }));

export function Header() {
  return (
    <header class="header">
      <a class="skip-link" href="#answer">{t.value.skipToAnswer}</a>
      <div class="brand">
        <img src={seal} width="160" height="160" alt="" />
        <div>
          <h1>{t.value.name}</h1>
          <p>{t.value.purpose}</p>
        </div>
      </div>
      <div class="header-controls">
        <Select
          label={t.value.language} options={LOCALES} value={locale.value}
          onChange={(next) => { locale.value = next; }}
        />
        <ThemeChoice />
        <CopyLink />
      </div>
    </header>
  );
}

function ThemeChoice() {
  const name = useId();
  return (
    <fieldset class="theme-choice">
      <legend class="visually-hidden">{t.value.theme}</legend>
      {THEMES.map(({ value, icon }) => (
        <label key={value} title={t.value.themes[value]}>
          <input
            type="radio" name={name} class="cover" checked={theme.value === value}
            onChange={() => { theme.value = value; }}
          />
          <Icon name={icon} />
          <span class="visually-hidden">{t.value.themes[value]}</span>
        </label>
      ))}
    </fieldset>
  );
}

function CopyLink() {
  const [news, setNews] = useState<'copied' | 'refused' | null>(null);
  useEffect(() => {
    if (news === null) return;
    const timer = setTimeout(() => setNews(null), NEWS_TIME);
    return () => clearTimeout(timer);
  }, [news]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pageLink.value);
      setNews('copied');
    } catch {
      setNews('refused');
    }
  };
  const { copyLink, linkCopied, linkNotCopied } = t.value;
  const said = news === null ? '' : news === 'copied' ? linkCopied : linkNotCopied;
  return (
    <>
      <Button class="copy-link" onClick={copy}>
        <Icon name={news === 'copied' ? 'check' : 'link'} />
        <span class="copy-words">
          <span data-hidden={news !== null || undefined}>{copyLink}</span>
          <span data-hidden={news === null || undefined}>{news === 'refused' ? linkNotCopied : linkCopied}</span>
        </span>
      </Button>
      <span class="visually-hidden" aria-live="polite">{said}</span>
    </>
  );
}
