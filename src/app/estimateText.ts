// What is only an estimate, in words, and the names of the links to the sources.

import { formatDate, type Messages } from '../i18n/index.ts';
import type { GameNames } from '../model/names.ts';
import type { Data, PackType, RuleSet } from '../model/types.ts';
import { packName } from './packName.ts';

/** Almost every set has such a pack, and the dates of all of them are estimates. */
const MANY_ALIKE: PackType[] = ['golden', 'signature', 'catch-up'];

/**
 * `key` is from `Built.estimates`. `names` and `t` have to be in the language of the page. All prices of one kind have
 * the same text, and so do all signature cards and all packs of one of the types above: the page then names them once
 * and shows all their sources.
 */
export function estimateText(key: string, data: Data, names: GameNames, t: Messages): string {
  const texts = t.sources.estimates;
  const [kind, name, ...rest] = key.split(':');
  switch (kind) {
    case 'model': return texts.pityCurve;
    case 'version': return texts.version(formatDate(name));
    case 'rules': return texts.rules(formatDate(name));
    case 'drops': return texts.drops(formatDate(rest[0]), dropTable(name as keyof RuleSet['drops'], t));
    case 'pack': {
      const pack = data.packs.find(({ id }) => id === name)!;
      return texts.pack(MANY_ALIKE.includes(pack.type) ? t.packTypes[pack.type] : packName(pack, names, t));
    }
    case 'signature': return texts.signature;
    case 'price': {
      const item = rest.length === 1 ? t.packTypes[name as PackType] : texts.wholeSets[rest[0] as 'adventure' | 'mini-set'];
      return texts.price(texts.inCurrency[rest.at(-1)!], item);
    }
    default: throw new RangeError(`no such estimate: ${key}`);
  }
}

/** Most tables are for one type of packs. */
export function dropTable(name: keyof RuleSet['drops'], { packTypes, sources: { estimates } }: Messages): string {
  return name === 'normal' || name === 'golden-expansion' ? estimates.dropTables[name] : packTypes[name];
}

/** The title of a page of the wiki, or the site of any other page. */
export function linkName(address: string): string {
  const { hostname, pathname } = new URL(address);
  // An archive has the whole address of the page in its own.
  const archived = pathname.indexOf('/http');
  if (hostname === 'web.archive.org' && archived >= 0) return linkName(address.slice(address.indexOf('/http', 8) + 1));
  if (hostname.endsWith('wiki.gg')) return decodeURIComponent(pathname.slice(pathname.lastIndexOf('/') + 1)).replaceAll('_', ' ');
  return hostname.replace(/^www\./, '');
}
