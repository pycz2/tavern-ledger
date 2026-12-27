// What stands on the pages: the choice of the player on the left, the answer on the right.

import { formatDate, t } from '../i18n/index.ts';
import type { Data } from '../model/types.ts';
import { Frame } from './Frame.tsx';
import { Note } from './Note.tsx';
import { Result } from './Result.tsx';
import { hasLinkFlaws, settings, update } from './state/settings.ts';
import { Select } from './ui/Select.tsx';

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
    />
  );
}
