// Who made this, whose names these are, and where to report a mistake.

import { t } from '../i18n/index.ts';
import { LOCALES } from '../i18n/locales.ts';
import { withoutIsolates } from '../i18n/words.ts';
import { locale } from './state/preferences.ts';
import { pageLink } from './state/settings.ts';

const REPOSITORY = 'https://github.com/pycz2/tavern-ledger';

export function Footer() {
  const {
    about, reportNumber, reportNumberTitle, reportNumberBody, reportTranslation, reportTranslationTitle,
    reportTranslationBody, sourceCode, dataSources, collection,
  } = t.value;
  const links = [
    [reportNumber, newIssue(reportNumberTitle, reportNumberBody(pageLink.value))],
    [reportTranslation, newIssue(reportTranslationTitle(`${LOCALES[locale.value].name}, ${locale.value}`), reportTranslationBody)],
    [dataSources, `${REPOSITORY}/blob/main/docs/data-sources.md`],
    [sourceCode, REPOSITORY],
  ];
  return (
    <footer class="footer">
      <div class="footer-inner">
        <p>{about} {collection.pictures}</p>
        <ul>
          {links.map(([text, address]) => <li key={text}><a href={address} rel="noopener">{text}</a></li>)}
        </ul>
      </div>
    </footer>
  );
}

function newIssue(title: string, body: string): string {
  return `${REPOSITORY}/issues/new?${new URLSearchParams({ title: withoutIsolates(title), body: withoutIsolates(body) })}`;
}
