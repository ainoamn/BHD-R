import 'server-only';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { readClaims } from '@/lib/portal-ops-data';
import { readSitePagesPublic, viewerCanPreviewDisabledPages } from '@/lib/site-control-neon';
import type { SitePagesClientView } from '@/lib/use-site-pages';

const EMPTY_VIEW: SitePagesClientView = { pages: {}, preview: false, ready: false };

/** Server snapshot so the public header and footer paint the saved page flags immediately. */
export async function loadSitePagesClientView(): Promise<SitePagesClientView> {
  if (!hasDatabaseUrl()) return { pages: {}, preview: false, ready: true };
  try {
    const [pages, preview] = await Promise.all([
      readSitePagesPublic(),
      readClaims().then((claims) => viewerCanPreviewDisabledPages(claims)),
    ]);
    return { pages: pages.pages, preview, ready: true };
  } catch {
    return EMPTY_VIEW;
  }
}
