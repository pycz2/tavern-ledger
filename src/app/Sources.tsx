// Why the numbers are what they are: how the program calculates, what is only an estimate, and who says all this.

import { formatDate, formatNumber, gameNames, t } from '../i18n/index.ts';
import { momentOf, rulesAt } from '../model/data.ts';
import { estimateSource } from '../model/estimates.ts';
import type { Data } from '../model/types.ts';
import { SideName } from './Answer.tsx';
import { ALL_TRIALS } from './calc/calculation.ts';
import { estimateText, linkName } from './estimateText.ts';
import { type Side, sidesOf } from './sides.ts';
import { calculatedSettings, settings, stale } from './state/settings.ts';
import { Disclosure } from './ui/Disclosure.tsx';
import { Section } from './ui/Section.tsx';

/** More links than this are folded. */
const MOST_LINKS = 3;

/** One line of a list: the same text can come from both sides and from several pages. */
interface Fact {
  sides: Set<Side>;
  addresses: Set<string>;
}

export function Sources({ data }: { data: Data }) {
  const { sources: texts } = t.value;
  const sides = sidesOf(data);
  const { version } = calculatedSettings.value ?? settings.value;

  const estimates = new Map<string, Fact>();
  const known = new Map<string, Fact>();
  for (const side of sides) {
    const add = (facts: Map<string, Fact>, text: string, address: string) => {
      const fact = facts.get(text) ?? { sides: new Set(), addresses: new Set() };
      fact.sides.add(side);
      fact.addresses.add(address);
      facts.set(text, fact);
    };
    // The cards of the goal are those of the chosen version on both sides.
    for (const moment of [momentOf(data, version, 'then')!, momentOf(data, version, side.when)!]) {
      const { date, source } = data.versions[moment.version];
      add(known, texts.version(formatDate(date)), source);
    }
    const rules = rulesAt(data, side.date);
    add(known, texts.rules(formatDate(rules.from)), rules.source);
    if (!('built' in side.state)) continue;
    for (const key of side.state.built.estimates) {
      // An answer for both days was built for the day of the version.
      const source = estimateSource(data, key, version, side.when) ?? estimateSource(data, key, version, 'then')!;
      add(estimates, estimateText(key, data, gameNames.value, t.value), source);
    }
  }
  const list = (title: string, facts: Map<string, Fact>) => (
    <>
      <h4>{title}</h4>
      <ul class="facts">
        {[...facts].map(([text, { sides: of, addresses }]) => (
          <li key={text}>
            <p>{text}{of.size < sides.length && <>{' '}<SideName side={[...of][0]} /></>}</p>
            <Links addresses={[...addresses]} />
          </li>
        ))}
      </ul>
    </>
  );
  return (
    <Section title={texts.title} class="sources" aria-busy={stale.value}>
      <p>{texts.method(formatNumber(ALL_TRIALS))}</p>
      {estimates.size > 0 && list(texts.estimated, estimates)}
      {list(texts.known, known)}
    </Section>
  );
}

function Links({ addresses }: { addresses: string[] }) {
  const names = addresses.map(linkName);
  const links = (
    <ul class="links">
      {addresses.map((address, i) => {
        // Two pages of one site get a number.
        const number = names.slice(0, i + 1).filter((name) => name === names[i]).length;
        return <li key={address}><a href={address} rel="noopener"><bdi>{names[i]}{number > 1 && ` (${number})`}</bdi></a></li>;
      })}
    </ul>
  );
  return addresses.length > MOST_LINKS
    ? <Disclosure summary={t.value.sources.pages(addresses.length)}>{links}</Disclosure>
    : links;
}
