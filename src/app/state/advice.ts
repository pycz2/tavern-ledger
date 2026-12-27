// Which pack to open next. The advice follows the settings by itself, as the calculation does.

import { computed, effect, signal } from '@preact/signals';

import { type Advised, adviseOn, type Scope } from '../../model/advice.ts';
import type { Settings } from '../../model/buildRequest.ts';
import type { EngineRunner } from '../../model/runner.ts';
import type { Data } from '../../model/types.ts';
import { calculatedSettings, calculation, settings } from './settings.ts';

/** In milliseconds. The player can still be changing something, for example the timer of a pack. */
const PAUSE = 200;

export const scope = signal<Scope>('settings');

/** While the player opens packs, the advice is more urgent than the large numbers. */
export const isHelperOpen = signal(false);

/** The last answer and what it belongs to. `advised` is null after a failure. */
export const advice = signal<{ settings: Settings; scope: Scope; advised: Advised | null } | null>(null);

/** `Pack.id` of the last pack that the player recorded. Among packs that are equally good, more of the same is easier. */
export const lastRecorded = signal<string | null>(null);

/** Then the advice would fail as well. The page tells about it once, and one button repeats both. */
export const isCalculationBroken = computed(() => calculation.value.status === 'failed');

/** What the last question was about. It can still wait for its turn. */
let last: { settings: Settings; scope: Scope } | null = null;
let again = () => {};

/** The page calls it once, after `start` of the settings. */
export function startAdvice(data: Data, runner: Pick<EngineRunner, 'advise'>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;

  const run = () => {
    const { settings, scope } = last!;
    const { signal } = controller = new AbortController();
    const show = (advised: Advised | null) => {
      if (!signal.aborted) advice.value = { settings, scope, advised };
    };
    adviseOn(data, runner, settings, scope, signal).then(show, (error) => {
      if (!signal.aborted) console.error(error);
      show(null);
    });
  };
  again = run;
  effect(() => {
    if (!isHelperOpen.value && isCalculationBroken.value) {
      controller?.abort();
      clearTimeout(timer);
      last = null;
      return;
    }
    // On the page the large numbers come first, and this follows them.
    const current = isHelperOpen.value ? settings.value : calculatedSettings.value;
    const of = scope.value;
    // After the window has closed, the last question is newer than the large numbers. They will follow.
    const isAsked = last?.scope === of && (last.settings === current || last.settings === settings.peek());
    if (current === null || isAsked) return;
    controller?.abort();
    clearTimeout(timer);
    last = { settings: current, scope: of };
    timer = setTimeout(run, isHelperOpen.peek() ? PAUSE : 0);
  });
}

/** Asks for the same advice again after a failure. */
export function retryAdvice() {
  advice.value = null;
  again();
}
