'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Native modal dialogs occupy the browser's top layer and make the rest of the
 * page inert. Keep alerts inside the uppermost modal so they remain visible
 * and usable while a report is open.
 */
export function MaintenanceTopLayer({ children }: { children: ReactNode }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = document.createElement('div');
    element.className = 'mw-top-layer';
    const supportsPopover = typeof element.showPopover === 'function';
    if (supportsPopover) element.setAttribute('popover', 'manual');
    document.body.appendChild(element);
    setContainer(element);

    let order: HTMLDialogElement[] = [];
    let previous: HTMLElement | null = null;
    let frame = 0;

    const modalDialogs = () =>
      Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).filter((dialog) => {
        try {
          return dialog.matches(':modal');
        } catch {
          return true;
        }
      });

    const show = () => {
      if (!supportsPopover) return;
      try {
        if (element.matches(':popover-open')) element.hidePopover();
        element.showPopover();
      } catch {
        /* Fixed positioning remains available. */
      }
    };

    const sync = (force = false) => {
      const dialogs = modalDialogs();
      const closed = order.some((dialog) => !dialogs.includes(dialog));
      const added = dialogs.filter((dialog) => !order.includes(dialog));
      order = [...order.filter((dialog) => dialogs.includes(dialog)), ...added];
      const target: HTMLElement = order[order.length - 1] ?? document.body;
      if (target !== previous || element.parentElement !== target) {
        target.appendChild(element);
        previous = target;
        show();
      } else if (force || closed || added.length) {
        show();
      }
    };

    sync(true);
    const observer = new MutationObserver((mutations) => {
      const relevant = mutations.some((mutation) => {
        if (mutation.type === 'attributes')
          return mutation.target instanceof HTMLDialogElement;
        return [...Array.from(mutation.addedNodes), ...Array.from(mutation.removedNodes)].some(
          (node) =>
            node instanceof HTMLElement &&
            node !== element &&
            (node.matches('dialog') || Boolean(node.querySelector('dialog'))),
        );
      });
      if (!relevant || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        sync();
      });
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['open'],
    });

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      element.remove();
    };
  }, []);

  return container ? createPortal(children, container) : null;
}
