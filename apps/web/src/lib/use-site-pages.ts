'use client';

import { createContext, createElement, useContext, type ReactNode } from 'react';
import type { SitePageId } from '@/lib/site-control-shared';

export type SitePagesClientView = {
  pages: Partial<Record<SitePageId, boolean>>;
  preview: boolean;
  ready: boolean;
};

const SitePagesContext = createContext<SitePagesClientView>({
  pages: {},
  preview: false,
  ready: false,
});

export function sitePageVisible(
  pages: Partial<Record<SitePageId, boolean>> | null,
  pageId: SitePageId,
  preview: boolean,
  ready = true,
): boolean {
  if (preview) return true;
  if (!ready) return false;
  if (!pages || !(pageId in pages)) return true;
  return pages[pageId] !== false;
}

export function SitePagesProvider({
  initial,
  children,
}: {
  initial: SitePagesClientView;
  children: ReactNode;
}) {
  return createElement(SitePagesContext.Provider, { value: initial }, children);
}

export function useSitePages(): SitePagesClientView {
  return useContext(SitePagesContext);
}
