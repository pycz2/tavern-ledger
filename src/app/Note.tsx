// A line that says that something is not as the player expects.

import type { ComponentChildren } from 'preact';

import { t } from '../i18n/index.ts';
import { Button } from './ui/Button.tsx';
import { Icon } from './ui/Icon.tsx';

export function Note({ children }: { children: ComponentChildren }) {
  return <p class="note"><Icon name="alert" /><span>{children}</span></p>;
}

/** Says what went wrong and offers to do it again. */
export function Failure({ text, onRetry }: { text: string; onRetry(): void }) {
  return (
    <div role="alert">
      <Note>{text}</Note>
      <Button kind="solid" onClick={onRetry}>{t.value.retry}</Button>
    </div>
  );
}
