// Every control in every state, on the real page. `npm run dev`, then `#gallery`.

import { useState } from 'preact/hooks';

import { GALLERY_TEXTS } from '../i18n/gallery.ts';
import { Frame } from './Frame.tsx';
import { locale } from './state/preferences.ts';
import { Button } from './ui/Button.tsx';
import { ChipGroup } from './ui/ChipGroup.tsx';
import { Disclosure } from './ui/Disclosure.tsx';
import { Icon } from './ui/Icon.tsx';
import { NumberField } from './ui/NumberField.tsx';
import { Radio } from './ui/Radio.tsx';
import { Section } from './ui/Section.tsx';
import { Select } from './ui/Select.tsx';
import { Slider } from './ui/Slider.tsx';
import { Switch } from './ui/Switch.tsx';

const RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;

export function Gallery() {
  const text = GALLERY_TEXTS[locale.value];
  const classes = text.classNames.map((label, i) => ({ value: String(i), label, disabled: i < 2 ? text.notYet : undefined }));
  const [rarities, setRarities] = useState<(typeof RARITIES)[number][]>(['epic', 'legendary']);
  // The first one was chosen for another version of the game.
  const [chosenClasses, setChosenClasses] = useState(['0', '4', '5']);
  const [sets, setSets] = useState<'all' | 'standard' | 'chosen'>('all');
  const [copies, setCopies] = useState<'any' | 'golden' | 'signature'>('any');
  const [buys, setBuys] = useState({ adventures: true, miniSets: false });
  const [percent, setPercent] = useState(80);
  const [extra, setExtra] = useState(10);
  const [pack, setPack] = useState('0');
  const [presses, setPresses] = useState(0);
  return (
    <div class="gallery">
      <Frame
        goal={(
          <>
            <Section title={text.rarities} aside={<Button onClick={() => setRarities([...RARITIES])}>{text.allSets}</Button>}>
              <ChipGroup
                label={text.rarities} selected={rarities} onChange={setRarities}
                options={RARITIES.map((value) => ({ value, label: text[value], mark: <Icon name={value} /> }))}
              />
              <ChipGroup
                label={text.classes} all={text.allClasses} options={classes} selected={chosenClasses} onChange={setChosenClasses}
              />
            </Section>
            <Section title={text.copies}>
              <Radio
                label={text.sets} value={sets} onChange={(next) => setSets(next)}
                options={(['all', 'standard', 'chosen'] as const).map((value) =>
                  ({ value, label: value === 'all' ? text.allSets : text[value] }))}
              />
              <Radio
                label={text.copies} value={copies} onChange={(next) => setCopies(next)}
                options={[
                  { value: 'any', label: text.any, hint: text.anyHint },
                  { value: 'golden', label: text.golden, hint: text.goldenHint },
                  { value: 'signature', label: text.signature, disabled: text.signatureReason },
                ]}
              />
              <Slider
                label={text.share} min={1} max={100} value={percent} valueText={text.shareText(percent)} onChange={setPercent}
              />
            </Section>
          </>
        )}
        answer={(
          <>
            <Section title={text.mainPack}>
              <Select
                label={text.mainPack} value={pack} onChange={setPack}
                options={text.packs.map((label, i) => ({ value: String(i), label }))}
              />
              <NumberField label={text.extra} min={0} max={100_000} value={extra} onChange={setExtra} />
              <Switch
                label={text.adventures} hint={text.adventuresHint} checked={buys.adventures}
                onChange={(adventures) => setBuys({ ...buys, adventures })}
              />
              <Switch
                label={text.miniSets} checked={buys.miniSets} onChange={(miniSets) => setBuys({ ...buys, miniSets })}
              />
              <div class="gallery-row">
                <Button kind="solid" onClick={() => setPresses(presses + 1)}>{text.add}</Button>
                <Button onClick={() => setPresses(presses + 1)}>{text.reset}</Button>
                <Button onClick={() => {}} disabled>{text.unavailable}</Button>
              </div>
              <Disclosure summary={text.more}><p>{text.moreText}</p></Disclosure>
            </Section>
          </>
        )}
        details={<Section title={text.plan}><p>{text.planText}</p><output class="visually-hidden">{presses}</output></Section>}
      />
    </div>
  );
}
