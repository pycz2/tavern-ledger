// What stands on the pages: the choice of the player on the left, the answer on the right, the details under both.

import { useMemo } from 'preact/hooks';

import { t } from '../i18n/index.ts';
import { availabilityAt } from '../model/availability.ts';
import type { Data } from '../model/types.ts';
import { CollectionSection } from './collection/CollectionSection.tsx';
import { DustForm } from './DustForm.tsx';
import { Frame } from './Frame.tsx';
import { GoalForm } from './goal/GoalForm.tsx';
import { Method } from './Method.tsx';
import { Note } from './Note.tsx';
import { NumbersBar } from './NumbersBar.tsx';
import { PacksForm } from './PacksForm.tsx';
import { Plan } from './Plan.tsx';
import { Result } from './Result.tsx';
import { Sources } from './Sources.tsx';
import { hasLinkFlaws, isUsual, reset, settings } from './state/settings.ts';
import { Timeline } from './Timeline.tsx';
import { Button } from './ui/Button.tsx';
import { WholeSets } from './WholeSets.tsx';

export function App({ data }: { data: Data }) {
  const { version } = settings.value;
  const available = useMemo(() => availabilityAt(data, version), [data, version]);
  return (
    <>
      <Frame
        timeline={<Timeline data={data} />}
        goal={(
          <>
            {hasLinkFlaws.value && <Note>{t.value.linkFlaws}</Note>}
            <GoalForm data={data} available={available} />
            <CollectionSection data={data} />
            <PacksForm data={data} available={available} />
            <DustForm available={available} />
            {!isUsual.value && <Button class="reset" onClick={startAgain}>{t.value.reset}</Button>}
          </>
        )}
        answer={<Result data={data} />}
        details={(
          <div class="details">
            <div class="details-to-buy">
              <Plan data={data} />
              <WholeSets data={data} />
            </div>
            <Method data={data} />
            <Sources data={data} />
          </div>
        )}
      />
      <NumbersBar data={data} />
    </>
  );
}

function startAgain() {
  reset();
  // The button is gone now, and the keyboard begins with the first setting.
  document.getElementById('goal')?.focus({ preventScroll: true });
}
