// The way from HSReplay to this page. The browser may not fetch the data from there, so the player carries it over:
// paste the link once, then open, copy and paste.

import { useEffect, useId, useRef, useState } from 'preact/hooks';

import { t } from '../../i18n/index.ts';
import { dataAddress, pageAddress, understand } from '../../model/collection.ts';
import { address, loadFile, news, receive, remember } from '../state/collection.ts';
import { Button } from '../ui/Button.tsx';
import { Disclosure } from '../ui/Disclosure.tsx';

/** Nobody types so many letters at once. The keyboard of a phone can paste without a paste event. */
const isPasted = ({ inputType, data }: InputEvent) => inputType === 'insertText' && (data?.length ?? 0) > 5;

/** A paste into one of these belongs to it. */
const TEXT_FIELDS = 'textarea, input:not([type=radio], [type=checkbox], [type=range])';

const isApple = /Mac|iPhone|iPad/.test(navigator.platform);
const isFirefox = /Firefox/.test(navigator.userAgent);
const outside = { target: '_blank', rel: 'noopener noreferrer' };

/** `onLink` comes before the focus goes to the next step. */
export function PasteField({ isDragged, onLink }: { isDragged: boolean; onLink(): void }) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLAnchorElement>(null);
  /** What the player has typed and the page has not read yet. */
  const [draft, setDraft] = useState<string | null>(null);
  const [isNew, setNew] = useState(false);
  const { collection: texts } = t.value;

  const take = (text: string) => {
    const kind = receive(text);
    // A wrong link stays in the field, so the player can mend it. A long text is of no use there.
    const isDone = kind === 'link' || kind === 'loaded';
    setDraft(isDone || text.length > 200 ? null : text);
    if (kind !== 'link') return;
    onLink();
    setNew(true);
  };
  useEffect(() => {
    if (!isNew) return;
    setNew(false);
    next.current?.focus();
  }, [isNew]);

  // Anywhere on the page, so that nobody has to look for the field after the copy.
  const latest = useRef(take);
  latest.current = take;
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      const { target } = event;
      const isElsewhere = target instanceof Element && target !== field.current && target.matches(TEXT_FIELDS);
      if (isElsewhere || text.trim() === '') return;
      event.preventDefault();
      latest.current(text);
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, []);

  const read = async () => {
    try {
      take(await navigator.clipboard.readText());
    } catch {
      news.value = { kind: 'paste-refused' };
      field.current!.focus();
    }
  };
  const link = address.value;
  return (
    <div class="collection-paste">
      <div class="field">
        <label for={id} class="field-label">{texts.link}</label>
        <input
          ref={field} id={id} type="text" inputMode="url" class="control" autocomplete="off" autocapitalize="off" spellcheck={false}
          value={draft ?? (link ? pageAddress(link) : '')}
          // What comes next takes the place of the old link.
          onFocus={({ currentTarget }) => currentTarget.select()}
          onInput={(event) => {
            const { value } = event.currentTarget;
            if (isPasted(event) && understand(value).kind !== 'unreadable') take(value);
            else setDraft(value);
          }}
          onChange={({ currentTarget: { value } }) => {
            if (value.trim() !== '') take(value);
            else {
              remember(null);
              setDraft(null);
            }
          }}
        />
      </div>
      {/* One button with a label on it would be two stops for the keyboard, so the field itself stays out of sight. */}
      <input
        ref={file} type="file" hidden accept=".json,.txt,application/json"
        onChange={({ currentTarget }) => {
          if (currentTarget.files?.[0]) void loadFile(currentTarget.files[0]);
          // The same file again is a change too.
          currentTarget.value = '';
        }}
      />
      <div class="field-buttons">
        {link && <a ref={next} class="button button-solid" href={dataAddress(link)} {...outside}>{texts.openData}</a>}
        {'readText' in (navigator.clipboard ?? {}) && <Button onClick={() => void read()}>{texts.paste}</Button>}
        <Button onClick={() => file.current!.click()}>{texts.load}</Button>
      </div>
      {isDragged ? <p class="hint">{texts.drop}</p> : link ? (
        <p class="hint">
          {isFirefox ? texts.copyFirefox : (
            <>{texts.copyHelp} <span class="keys-hint">{texts.copyKeys(isApple ? 'Cmd' : 'Ctrl')}</span></>
          )}
        </p>
      ) : <p class="hint">{texts.linkHelp}</p>}
      {!link && (
        <>
          <a class="collection-link" href="https://hsreplay.net/collection/mine/" {...outside}>{texts.linkHelpPage}</a>
          <Disclosure summary={texts.noneYet}>
            <p>{texts.noneYetHelp}</p>
            <a class="collection-link" href="https://hsreplay.net/downloads/" {...outside}>{texts.noneYetPage}</a>
          </Disclosure>
        </>
      )}
    </div>
  );
}
