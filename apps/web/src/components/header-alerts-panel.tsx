'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

/** Dropdown rendered on the document so the frosted header cannot wash it out. */
export function HeaderAlertsPanel({
  open,
  anchorRef,
  panelId,
  label,
  onClose,
  children,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  panelId: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      const target = event.target as Node;
      if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [anchorRef, onClose, open]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    const place = () => {
      const anchor = anchorRef.current;
      const panel = panelRef.current;
      if (!anchor || !panel) return;
      const rect = anchor.getBoundingClientRect();
      const narrow = window.innerWidth <= 640;
      const width = narrow
        ? Math.max(240, window.innerWidth - 24)
        : Math.min(Math.max(panel.offsetWidth, 320), window.innerWidth - 24);
      const height = panel.offsetHeight || 240;
      let top = rect.bottom + 8;
      if (top + height > window.innerHeight - 8 && rect.top - height - 8 >= 8) {
        top = Math.max(8, rect.top - height - 8);
      }
      const rtl = getComputedStyle(anchor).direction === 'rtl';
      let left = narrow ? 12 : rtl ? rect.left : rect.right - width;
      left = Math.min(Math.max(12, left), window.innerWidth - width - 12);
      setCoords({ top, left, width });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchorRef, open]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      ref={panelRef}
      id={panelId}
      className="header-stay-alerts__panel is-portal"
      role="dialog"
      aria-label={label}
      style={{
        top: coords?.top ?? 0,
        left: coords?.left ?? 0,
        width: coords?.width,
        visibility: coords ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
