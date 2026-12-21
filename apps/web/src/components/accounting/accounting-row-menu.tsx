'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

/**
 * Compact row actions: vertical ⋮-style three strokes that open every action
 * in one dropdown (print / send / lifecycle / task / docs).
 */
export function AccountingRowMenu({
  locale,
  children,
  label,
  portal = false,
  zIndex = 1100,
  compact = false,
  glyph = 'bars',
}: {
  locale: 'ar' | 'en';
  children: ReactNode;
  label?: string;
  /** Lift the panel above modal overflow so table actions stay visible. */
  portal?: boolean;
  zIndex?: number;
  compact?: boolean;
  /** `lines` is the three horizontal strokes; `bars` is the existing row menu. */
  glyph?: 'bars' | 'lines';
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerLabel = label ?? (ar ? 'إجراءات الصف' : 'Row actions');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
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

  useLayoutEffect(() => {
    if (!open || !portal) {
      setCoords(null);
      return;
    }
    const place = () => {
      const trigger = triggerRef.current;
      const panel = panelRef.current;
      if (!trigger || !panel) return;
      const rect = trigger.getBoundingClientRect();
      const width = panel.offsetWidth || 220;
      const height = panel.offsetHeight || 180;
      const rtl = getComputedStyle(trigger).direction === 'rtl';
      let top = rect.bottom + 4;
      if (top + height > window.innerHeight - 8) {
        top = Math.max(8, rect.top - 4 - height);
      }
      let left = rtl ? rect.right - width : rect.left;
      left = Math.min(Math.max(8, left), window.innerWidth - width - 8);
      setCoords({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, portal]);

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setOpen(true);
    }
  };

  const panel = (
    <div
      ref={panelRef}
      id={menuId}
      className={`accounting-row-menu__panel${open ? ' is-open' : ''}${portal ? ' is-portal' : ''}`}
      role="menu"
      hidden={!open}
      style={
        portal
          ? {
              top: coords?.top ?? 0,
              left: coords?.left ?? 0,
              zIndex,
              visibility: coords ? 'visible' : 'hidden',
            }
          : undefined
      }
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
  );

  return (
    <div
      className={`accounting-row-menu${open ? ' is-open' : ''}${compact ? ' is-compact' : ''}`}
      ref={rootRef}
    >
      <button
        ref={triggerRef}
        type="button"
        className="accounting-row-menu__trigger"
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKey}
      >
        <span
          className={`accounting-row-menu__glyph${glyph === 'lines' ? ' is-lines' : ''}`}
          aria-hidden="true"
        >
          <i />
          <i />
          <i />
        </span>
      </button>
      {portal ? (mounted ? createPortal(panel, document.body) : null) : panel}
    </div>
  );
}
