import 'server-only';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { readSitePagesPublic } from '@/lib/site-control-neon';
import type { SitePagesClientView } from '@/lib/use-site-pages';

const EMPTY_VIEW: SitePagesClientView = { pages: {}, preview: false, ready: false };

/** Server snapshot so the public header and footer paint the saved page flags immediately. */
export async function loadSitePagesClientView(): Promise<SitePagesClientView> {
  if (!hasDatabaseUrl()) return { pages: {}, preview: false, ready: true };
  try {
    const pages = await readSitePagesPublic();
    // Public chrome follows the saved flags for every viewer, including the site owner.
    return { pages: pages.pages, preview: false, ready: true };
  } catch {
    return EMPTY_VIEW;
  }
}
