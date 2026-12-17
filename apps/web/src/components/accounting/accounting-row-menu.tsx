'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

/**
 * Compact row actions: vertical ⋮-style three strokes that open every action
 * in one dropdown (print / send / lifecycle / task / docs).
 */
export function AccountingRowMenu({
  locale,
  children,
  label,
}: {
  locale: 'ar' | 'en';
  children: ReactNode;
  label?: string;
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerLabel = label ?? (ar ? 'إجراءات الصف' : 'Row actions');

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setOpen(true);
    }
  };

  return (
    <div className={`accounting-row-menu${open ? ' is-open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="accounting-row-menu__trigger"
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKey}
      >
        <span className="accounting-row-menu__glyph" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </button>
      <div
        id={menuId}
        className={`accounting-row-menu__panel${open ? ' is-open' : ''}`}
        role="menu"
        hidden={!open}
        onClick={(event) => {
          const target = event.target as HTMLElement | null;
          // Keep the menu mounted so task/modals inside children stay alive;
          // only close after choosing a plain action trigger.
          if (target?.closest('button, a') && !target.closest('.accounting-hub__modal, .ops-modal')) {
            setOpen(false);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
