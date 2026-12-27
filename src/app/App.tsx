// What stands on the pages: the choice of the player on the left, the answer on the right.

import { useMemo } from 'preact/hooks';

import { t } from '../i18n/index.ts';
import { availabilityAt } from '../model/availability.ts';
import type { Data } from '../model/types.ts';
import { DustForm } from './DustForm.tsx';
import { Frame } from './Frame.tsx';
import { GoalForm } from './GoalForm.tsx';
import { Note } from './Note.tsx';
import { PacksForm } from './PacksForm.tsx';
import { PhoneBar } from './PhoneBar.tsx';
import { Result } from './Result.tsx';
import { hasLinkFlaws, settings } from './state/settings.ts';
import { Timeline } from './Timeline.tsx';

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
            <PacksForm data={data} available={available} />
            <DustForm available={available} />
          </>
        )}
        answer={<Result data={data} />}
      />
      <PhoneBar data={data} />
    </>
  );
}
