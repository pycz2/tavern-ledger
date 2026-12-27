import type { ComponentChildren } from 'preact';

import type { Settings } from '../model/buildRequest.ts';
import { update } from './state/settings.ts';
import { Button } from './ui/Button.tsx';

/** A button in the answer that changes the settings. */
export function SettingsButton({ change, isMain = false, children }: {
  change: Partial<Settings>;
  isMain?: boolean;
  children: ComponentChildren;
}) {
  const apply = () => {
    update(change);
    // The new answer has no such button. Without this the keyboard would start again at the top of the page.
    document.getElementById('answer')?.focus({ preventScroll: true });
  };
  return <Button kind={isMain ? 'solid' : 'quiet'} onClick={apply}>{children}</Button>;
}
