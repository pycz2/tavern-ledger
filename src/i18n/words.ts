// What the texts of every language need: the form of a word after a number, and names inside a text of the other
// direction. Nothing here depends on the page, so the files with the texts can use it anywhere.

export type Forms = Partial<Record<Intl.LDMLPluralRule, string>>;

const rules = new Map<string, { select: Intl.PluralRules; format: Intl.NumberFormat }>();

/**
 * The form of a word for a number, by the rules of the language `tag`. A `#` in the form becomes the number itself:
 * `plural('en-US', 2, { one: '# pack', other: '# packs' })` is "2 packs". The tests call every text with numbers of
 * all kinds, so a form that somebody forgot is found there.
 */
export function plural(tag: string, number: number, forms: Forms): string {
  let known = rules.get(tag);
  if (!known) {
    known = { select: new Intl.PluralRules(tag), format: new Intl.NumberFormat(tag) };
    rules.set(tag, known);
  }
  const rule = known.select.select(number);
  if (forms[rule] === undefined) console.error(`${tag} needs the form "${rule}" for ${number}: ${JSON.stringify(forms)}`);
  const form = forms[rule] ?? forms.other ?? Object.values(forms).at(-1)!;
  return form.replace('#', () => known.format.format(number));
}

const FIRST_STRONG = '\u2068';
const END = '\u2069';

/**
 * Keeps the order of the letters inside `text` apart from the text around it. In Arabic and Urdu every inserted value
 * needs it, or an English name takes the full stop and the numbers beside it along to its own side.
 */
export function isolate(text: string | number): string {
  const inside = String(text);
  // Names from the game come isolated already, and so do lists of them.
  return inside.startsWith(FIRST_STRONG) && inside.endsWith(END) ? inside : FIRST_STRONG + inside + END;
}

/** For a place outside of the page, such as the title of a report. */
export function withoutIsolates(text: string): string {
  return text.replaceAll(FIRST_STRONG, '').replaceAll(END, '');
}

