// What has just happened to the collection, with the way back after a large change.

import { sentences, t } from '../../i18n/index.ts';
import { before, type News, news, takeBack } from '../state/collection.ts';
import { Button } from '../ui/Button.tsx';

export function NewsLine() {
  const { takeBack: label } = t.value.collection;
  return (
    <div class="collection-news">
      <p aria-live="polite">{news.value && textOf(news.value)}</p>
      {before.value !== undefined && (
        <Button
          onClick={() => {
            takeBack();
            // This button is gone now.
            [...document.querySelectorAll<HTMLElement>('.collection [data-home]')].at(-1)!.focus();
          }}
        >
          {label}
        </Button>
      )}
    </div>
  );
}

function textOf(what: News): string {
  const { news: texts } = t.value.collection;
  switch (what.kind) {
    case 'loaded': return what.ignored > 0 ? sentences(texts.loaded, texts.ignored(what.ignored)) : texts.loaded;
    case 'all': case 'none': return texts[what.kind](what.cards);
    case 'nothing-inside': return texts.nothingInside;
    case 'other-tab': return texts.otherTab;
    case 'no-number': return texts.noNumber;
    case 'paste-refused': return texts.pasteRefused;
    default: return texts[what.kind];
  }
}
