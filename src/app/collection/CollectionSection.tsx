// The collection on the left page: how large it is, its file, and the way to the window with all cards.

import { useEffect, useMemo, useState } from 'preact/hooks';

import { formatNumber, t } from '../../i18n/index.ts';
import { totals } from '../../model/collection.ts';
import { momentOf } from '../../model/data.ts';
import type { Data } from '../../model/types.ts';
import { Note } from '../Note.tsx';
import { address, clear, isKept, loadFile, saveFile } from '../state/collection.ts';
import { settings } from '../state/settings.ts';
import { Button } from '../ui/Button.tsx';
import { Section } from '../ui/Section.tsx';
import { CollectionWindow } from './CollectionWindow.tsx';
import { NewsLine } from './NewsLine.tsx';
import { PasteField } from './PasteField.tsx';

export function CollectionSection({ data }: { data: Data }) {
  const [isOpen, setOpen] = useState(false);
  const isDragged = useDroppedFile();
  const { collection } = settings.value;
  const { collection: texts } = t.value;
  const toStart = () => document.querySelector<HTMLElement>('.collection [data-home]')!.focus();
  return (
    <Section title={texts.title} class="collection" data-dragged={isDragged || undefined}>
      <p>{collection ? <Summary data={data} /> : texts.invitation}</p>
      <div class="collection-buttons">
        <Button kind="solid" data-home onClick={() => setOpen(true)}>{texts.open}</Button>
        {collection && <Button onClick={saveFile}>{texts.save}</Button>}
        {(collection || address.value) && (
          <Button
            onClick={() => {
              clear();
              // This button is gone now.
              toStart();
            }}
          >
            {texts.clear}
          </Button>
        )}
      </div>
      {!isOpen && <NewsLine />}
      {!isKept.value && <Note>{texts.notKept}</Note>}
      <PasteField isDragged={isDragged} onLink={() => setOpen(false)} />
      {isOpen && (
        <CollectionWindow
          data={data}
          onClose={() => {
            setOpen(false);
            // Safari gives no focus to a button that the mouse clicks, so it does not know where to go back to.
            toStart();
          }}
        />
      )}
    </Section>
  );
}

function Summary({ data }: { data: Data }) {
  const { collection } = settings.value;
  const [copies, most] = useMemo(() => {
    const all = [...totals(data, collection, momentOf(data, data.versions.at(-1)!.id, 'now')!).values()].flatMap(Object.values);
    return [all.reduce((sum, { copies }) => sum + copies, 0), all.reduce((sum, { most }) => sum + most, 0)];
  }, [data, collection]);
  return <strong>{t.value.collection.summary(formatNumber(copies), formatNumber(most), formatNumber(collection?.dust ?? 0))}</strong>;
}

/** A file can fall anywhere on the page. Beside a small target the browser would open it in place of the site. */
function useDroppedFile(): boolean {
  const [isDragged, setDragged] = useState(false);
  useEffect(() => {
    const hasFile = ({ dataTransfer }: DragEvent) => dataTransfer?.types.includes('Files');
    const over = (event: DragEvent) => {
      if (!hasFile(event)) return;
      event.preventDefault();
      setDragged(true);
    };
    const leave = ({ relatedTarget }: DragEvent) => relatedTarget === null && setDragged(false);
    const drop = (event: DragEvent) => {
      if (!hasFile(event)) return;
      event.preventDefault();
      setDragged(false);
      const file = event.dataTransfer!.files[0];
      if (file) void loadFile(file);
    };
    addEventListener('dragover', over);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', over);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', drop);
    };
  }, []);
  return isDragged;
}
