// The advice on the right page, and the way to the window where the player records opened packs.

import { useRef, useState } from 'preact/hooks';

import { t } from '../../i18n/index.ts';
import type { Data } from '../../model/types.ts';
import { advice, isCalculationBroken } from '../state/advice.ts';
import { calculation } from '../state/settings.ts';
import { Button } from '../ui/Button.tsx';
import { Section } from '../ui/Section.tsx';
import { Advice } from './Advice.tsx';
import { HelperWindow, isAdviceStale } from './HelperWindow.tsx';

export function HelperSection({ data }: { data: Data }) {
  const [isOpen, setOpen] = useState(false);
  const block = useRef<HTMLDivElement>(null);
  const { helper: texts } = t.value;
  if (!isOpen && (isCalculationBroken.value || calculation.value.emptyGoal || advice.value?.advised?.kind === 'empty-goal')) return null;
  return (
    <Section title={texts.title} class="helper-section" aria-busy={isAdviceStale()}>
      <Advice data={data} />
      <div ref={block} class="helper-open">
        <Button kind="solid" data-home onClick={() => setOpen(true)}>{texts.open}</Button>
        <p class="hint">{texts.explanation}</p>
      </div>
      {isOpen && (
        <HelperWindow
          data={data}
          onClose={() => {
            setOpen(false);
            // Safari gives no focus to a button that the mouse clicks, so it does not know where to go back to.
            block.current!.querySelector<HTMLElement>('[data-home]')!.focus();
          }}
        />
      )}
    </Section>
  );
}
