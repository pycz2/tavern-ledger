// What stands on the pages: the choice of the player on the left, the answer on the right, the details under both.

import { formatDate, t } from '../i18n/index.ts';
import type { Data } from '../model/types.ts';
import { Frame } from './Frame.tsx';
import { Note } from './Note.tsx';
import { Plan } from './Plan.tsx';
import { Result } from './Result.tsx';
import { Sources } from './Sources.tsx';
import { hasLinkFlaws, settings, update } from './state/settings.ts';
import { Select } from './ui/Select.tsx';
import { WholeSets } from './WholeSets.tsx';

export function App({ data }: { data: Data }) {
  const versions = data.versions.toReversed();
  return (
    <Frame
      goal={(
        <>
          {hasLinkFlaws.value && <Note>{t.value.linkFlaws}</Note>}
          <Select
            label={t.value.version} value={settings.value.version}
            options={versions.map(({ id, date }) => ({ value: id, label: formatDate(date) }))}
            onChange={(version) => update({ version })}
          />
        </>
      )}
      answer={<Result data={data} />}
      details={(
        <div class="details">
          <div class="details-to-buy">
            <Plan data={data} />
            <WholeSets data={data} />
          </div>
          <Sources data={data} />
        </div>
      )}
    />
  );
}
