// A page of the ledger over all others, with a title and a button that closes it.

import type { ComponentChildren } from 'preact';
import { useId, useLayoutEffect, useRef } from 'preact/hooks';

import { t } from '../../i18n/index.ts';
import { Button } from './Button.tsx';
import { Icon } from './Icon.tsx';
import { classes } from './root.ts';

export function Window({ title, class: name, footer, onClose, onKeyDown, children }: {
  title: string;
  class?: string;
  /** Stays in sight wherever the player scrolls. */
  footer?: ComponentChildren;
  onClose(): void;
  onKeyDown?(event: KeyboardEvent): void;
  children: ComponentChildren;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** Who marks a text in the window can let the mouse go outside. */
  const isPressedOutside = useRef(false);
  useLayoutEffect(() => {
    dialog.current!.showModal();
    // The first field would open the keyboard of a phone.
    heading.current!.focus();
  }, []);
  return (
    <dialog
      ref={dialog} class={classes('page', 'window', name)} aria-labelledby={id} onClose={onClose}
      // The dark around the window belongs to the dialog itself.
      onPointerDown={({ target, currentTarget }) => {
        isPressedOutside.current = target === currentTarget;
      }}
      onClick={({ target, currentTarget }) => target === currentTarget && isPressedOutside.current && currentTarget.close()}
      onKeyDown={onKeyDown}
    >
      <div class="page-head">
        <h2 ref={heading} id={id} tabIndex={-1} data-home>{title}</h2>
        <Button aria-label={t.value.collection.close} onClick={() => dialog.current!.close()}><Icon name="cross" /></Button>
      </div>
      <div class="window-scroll">
        <div class="page-ruled">{children}</div>
      </div>
      {footer}
    </dialog>
  );
}
