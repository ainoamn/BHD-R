'use client';

import { useEffect, useState } from 'react';
import type { SitePageId } from '@/lib/site-control-shared';

export type SitePagesClientView = {
  pages: Partial<Record<SitePageId, boolean>>;
  preview: boolean;
};

export function sitePageVisible(
  pages: Partial<Record<SitePageId, boolean>> | null,
  pageId: SitePageId,
  preview: boolean,
): boolean {
  if (preview) return true;
  if (!pages || !(pageId in pages)) return true;
  return pages[pageId] !== false;
}

export function useSitePages(): SitePagesClientView {
  const [view, setView] = useState<SitePagesClientView>({ pages: {}, preview: false });
  useEffect(() => {
    let cancelled = false;
    fetch('/api/site/public-control', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => (response.ok ? ((await response.json()) as SitePagesClientView) : null))
      .then((payload) => {
        if (!cancelled && payload) setView({ pages: payload.pages ?? {}, preview: Boolean(payload.preview) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return view;
}
