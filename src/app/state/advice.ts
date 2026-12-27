// Which pack to open next. The advice follows the settings by itself, as the calculation does.

import { effect, signal } from '@preact/signals';

import { type Advised, adviseOn, type Scope } from '../../model/advice.ts';
import type { Settings } from '../../model/buildRequest.ts';
import type { EngineRunner } from '../../model/runner.ts';
import type { Data } from '../../model/types.ts';
import { calculatedSettings, settings } from './settings.ts';

/** In milliseconds. The player can still be changing something, for example the timer of a pack. */
const PAUSE = 200;

export const scope = signal<Scope>('settings');

/** While the player opens packs, the advice is more urgent than the large numbers. */
export const isHelperOpen = signal(false);

/** The last answer and what it belongs to. `advised` is null after a failure. */
export const advice = signal<{ settings: Settings; scope: Scope; advised: Advised | null } | null>(null);

/** `Pack.id` of the last pack that the player recorded. Among packs that are equally good, more of the same is easier. */
export const lastRecorded = signal<string | null>(null);

let running: { settings: Settings; scope: Scope; controller: AbortController } | null = null;
let again = () => {};

/** The page calls it once, after `start` of the settings. */
export function startAdvice(data: Data, runner: Pick<EngineRunner, 'advise'>) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = (current: Settings, of: Scope) => {
    const controller = new AbortController();
    running = { settings: current, scope: of, controller };
    const show = (advised: Advised | null) => {
      if (!controller.signal.aborted) advice.value = { settings: current, scope: of, advised };
    };
    adviseOn(data, runner, current, of, controller.signal).then(show, (error) => {
      if (!controller.signal.aborted) console.error(error);
      show(null);
    });
  };
  again = () => {
    if (running) run(running.settings, running.scope);
  };
  effect(() => {
    // On the page the large numbers come first, and this follows them.
    const current = isHelperOpen.value ? settings.value : calculatedSettings.value;
    const of = scope.value;
    if (current === null || (running?.settings === current && running.scope === of)) return;
    running?.controller.abort();
    running = null;
    clearTimeout(timer);
    timer = setTimeout(() => run(current, of), isHelperOpen.peek() ? PAUSE : 0);
  });
}

/** Asks for the same advice again after a failure. */
export function retryAdvice() {
  advice.value = null;
  again();
}
