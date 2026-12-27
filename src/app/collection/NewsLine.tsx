// What has just happened to the collection or the goal, with the way back after a large change.

import { useRef } from 'preact/hooks';

import { sentences, t } from '../../i18n/index.ts';
import { before, type News as What, news, takeBack } from '../state/collection.ts';
import { Button } from '../ui/Button.tsx';

export function NewsLine() {
  return <News text={news.value && textOf(news.value)} onTakeBack={before.value === undefined ? undefined : takeBack} />;
}

/** `onTakeBack` is only there while there is a way back. */
export function News({ text, onTakeBack }: { text: string | null; onTakeBack?: () => void }) {
  const line = useRef<HTMLDivElement>(null);
  return (
    <div ref={line} class="news">
      <p aria-live="polite">{text}</p>
      {onTakeBack && (
        <Button
          onClick={() => {
            onTakeBack();
            // This button is gone now.
            line.current!.closest('dialog, section, .home')!.querySelector<HTMLElement>('[data-home]')!.focus();
          }}
        >
          {t.value.collection.takeBack}
        </Button>
      )}
    </div>
  );
}

function textOf(what: What): string {
  const { news: texts } = t.value.collection;
  switch (what.kind) {
    case 'loaded': return what.ignored > 0 ? sentences(texts.loaded, texts.ignored(what.ignored)) : texts.loaded;
    case 'all': case 'none': return texts[what.kind](what.cards);
    case 'recorded': {
      const { recorded, copies } = t.value.helper;
      return what.copies > 0 ? sentences(recorded(what.pack), copies(what.copies)) : recorded(what.pack);
    }
    case 'nothing-inside': return texts.nothingInside;
    case 'other-tab': return texts.otherTab;
    case 'no-number': return texts.noNumber;
    case 'paste-refused': return texts.pasteRefused;
    default: return texts[what.kind];
  }
}
