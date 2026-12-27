// The code of a deck: its cards go into the goal.

import { useEffect, useId, useRef, useState } from 'preact/hooks';

import { t } from '../../i18n/index.ts';
import { readDeck } from '../../model/goal.ts';
import type { Data } from '../../model/types.ts';
import { addDeck } from '../state/goal.ts';

export function DeckField({ data }: { data: Data }) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const { goalCards: texts } = t.value;
  const take = (text: string) => setDraft(addDeck(data, text) || text.length > 200 ? '' : text);

  const latest = useRef(take);
  latest.current = take;
  useEffect(() => {
    // A deck code means the same wherever the player pastes it, so nobody has to look for the field after the copy.
    const paste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      const isHere = event.target === field.current;
      if (text.trim() === '' || (!isHere && !readDeck(text))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      latest.current(text);
    };
    document.addEventListener('paste', paste, true);
    return () => document.removeEventListener('paste', paste, true);
  }, []);
  return (
    <div class="field deck-field">
      <label for={id} class="field-label">{texts.deck}</label>
      <input
        ref={field} id={id} type="text" class="control" autocomplete="off" autocapitalize="off" spellcheck={false}
        value={draft} aria-describedby={`${id}-hint`}
        onInput={({ currentTarget: { value } }) => {
          // The keyboard of a phone can paste without a paste event.
          if (readDeck(value)) take(value);
          else setDraft(value);
        }}
        onChange={({ currentTarget: { value } }) => value.trim() !== '' && take(value)}
      />
      <p id={`${id}-hint`} class="hint">{texts.deckHint}</p>
    </div>
  );
}
