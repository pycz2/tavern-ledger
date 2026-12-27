// The window with the whole collection: a page of the ledger with a line for each set.

import { useMemo, useState } from 'preact/hooks';

import { t } from '../../i18n/index.ts';
import { MOST_DUST, totals } from '../../model/collection.ts';
import { momentOf, RARITIES } from '../../model/data.ts';
import type { Data } from '../../model/types.ts';
import { useCardNames } from '../cardNames.ts';
import { Failure } from '../Note.tsx';
import { edit } from '../state/collection.ts';
import { settings } from '../state/settings.ts';
import { Icon } from '../ui/Icon.tsx';
import { NumberField } from '../ui/NumberField.tsx';
import { SearchField } from '../ui/SearchField.tsx';
import { Switch } from '../ui/Switch.tsx';
import { Window } from '../ui/Window.tsx';
import { CollectionCards } from './CollectionCards.tsx';
import { Found } from './Found.tsx';
import { NewsLine } from './NewsLine.tsx';
import { SetRow } from './SetRow.tsx';
import { setsOfGoal, shelfOf } from './shelf.ts';
import { Years } from './ShelfSet.tsx';

export function CollectionWindow({ data, onClose }: { data: Data; onClose(): void }) {
  const [text, setText] = useState('');
  const shelf = useMemo(() => shelfOf(data), [data]);
  const { collection, goal } = settings.value;
  const inGoal = useMemo(() => setsOfGoal(data, settings.value, shelf), [data, goal, settings.value.version]);
  // Who collects a few sets does not need the others.
  const [isGoalOnly, setGoalOnly] = useState(goal.sets !== 'all');
  const { isFailed, retry } = useCardNames();
  const { collection: texts } = t.value;

  const bySet = totals(data, collection, momentOf(data, data.versions.at(-1)!.id, 'now')!);
  const row = (set: string) => <SetRow key={set} data={data} set={set} cards={shelf.get(set)!} totals={bySet.get(set)!} />;
  const shown = data.sets.filter((set) => bySet.has(set.id) && (!isGoalOnly || inGoal.has(set.id)));
  return (
    <Window title={texts.title} class="collection-window" footer={<NewsLine />} onClose={onClose} onKeyDown={goOn}>
      <div class="window-tools">
        <SearchField label={texts.search} value={text} onChange={setText} />
        <NumberField
          label={texts.dust} min={0} max={MOST_DUST} value={collection?.dust ?? 0}
          onChange={(dust) => edit((before) => ({ ...before, dust }))}
        />
      </div>
      {isFailed && <Failure text={t.value.trouble.cardNamesFailed} onRetry={retry} />}
      {text.trim() !== '' ? (
        <Found text={text} shelf={shelf} row={row} list={(cards, label) => <CollectionCards data={data} cards={cards} label={label} isMixed />} />
      ) : (
        <>
          {inGoal.size < bySet.size && (
            <Switch label={texts.onlyGoal} checked={isGoalOnly} onChange={setGoalOnly} />
          )}
          <p class="hint">{texts.howTo}</p>
          <ul class="legend">
            {RARITIES.map((rarity) => <li key={rarity}><Icon name={rarity} />{t.value.rarityNames[rarity]}</li>)}
          </ul>
          <Years sets={shown} row={row} />
        </>
      )}
    </Window>
  );
}

/** Enter goes on to the next number, so one hand on the digits is enough for all sets. */
function goOn(event: KeyboardEvent) {
  const field = event.target as HTMLElement;
  if (event.key !== 'Enter' || !field.matches('.copies input')) return;
  event.preventDefault();
  const fields = [...document.querySelectorAll<HTMLInputElement>('.copies input')];
  fields[fields.indexOf(field as HTMLInputElement) + (event.shiftKey ? -1 : 1)]?.focus();
}
