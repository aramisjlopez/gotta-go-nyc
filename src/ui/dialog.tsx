import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { close, type Overlay, overlay } from '../app/router.ts';
import { t } from '../i18n/index.ts';
import { calm } from './arrow.tsx';
import { Icon } from './icons.tsx';

interface Props {
  name: Overlay;
  title: string;
  /** Stays in sight at the bottom while the rest scrolls. */
  foot?: ComponentChildren;
  class?: string;
  /** Draws its own heading and way out. */
  bare?: boolean;
  children: ComponentChildren;
}

/**
 * A real `<dialog>`: the browser keeps the focus inside, makes the page behind it inert and hands the focus back at
 * the end. It opens from the bottom on phones and over the panel on wide screens. Back closes it.
 */
export function Dialog({ name, title, foot, class: extra = '', bare = false, children }: Props) {
  const on = overlay.value === name;
  const [shown, setShown] = useState(on);
  const box = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    if (on && !shown) setShown(true);
    const el = box.current;
    if (on && el && !el.open) el.showModal();
  }, [on, shown]);

  useEffect(() => {
    const el = box.current;
    if (on || !shown || !el) return;
    const finish = () => {
      if (el.open) el.close();
      setShown(false);
    };
    if (calm()) {
      finish();
      return;
    }
    el.dataset.leaving = '';
    const leaving = el.animate([{}, { transform: 'translateY(24px)', opacity: 0 }], {
      duration: 140,
      easing: 'cubic-bezier(0.5, 0, 0.9, 0.4)',
    });
    leaving.onfinish = finish;
    return () => {
      leaving.cancel();
      delete el.dataset.leaving;
    };
  }, [on, shown]);

  if (!on && !shown) return null;
  return (
    <dialog
      ref={box}
      class={`dialog ${extra}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={() => {
        if (overlay.peek() === name) close();
      }}
      // A tap on the shade behind it. Everything inside sits in `.dialog__box`, so only the shade is the dialog itself.
      onClick={(event) => {
        if (event.target === box.current) close();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div class="dialog__box">
        {!bare && (
          <header class="dialog__head">
            <h2>{title}</h2>
            <button type="button" class="tool" aria-label={t().close} onClick={close}>
              <Icon name="x" />
            </button>
          </header>
        )}
        <div class="dialog__body">{children}</div>
        {foot && <footer class="dialog__foot">{foot}</footer>}
      </div>
    </dialog>
  );
}
