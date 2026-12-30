import 'server-only';
import { notFound } from 'next/navigation';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { readClaims } from '@/lib/portal-ops-data';
import {
  isSitePageEnabled,
  readMaintenancePublic,
  viewerCanPreviewDisabledPages,
} from '@/lib/site-control-neon';
import type { SitePageId } from '@/lib/site-control-shared';

/**
 * Call from a public or portal page to honour site-page toggles
 * and hard maintenance. Site owner and appointed managers can still open a disabled page.
 */
export async function assertPublicSitePages(...pageIds: SitePageId[]): Promise<void> {
  for (const pageId of pageIds) await assertPublicSitePage(pageId);
}

export async function assertPublicSitePage(pageId: SitePageId): Promise<void> {
  if (!hasDatabaseUrl()) return;
  try {
    const maintenance = await readMaintenancePublic();
    if (maintenance.enabled && maintenance.mode === 'hard') notFound();
    if (await isSitePageEnabled(pageId)) return;
    if (await viewerCanPreviewDisabledPages(await readClaims())) return;
    notFound();
  } catch (error) {
    if (error && typeof error === 'object' && 'digest' in error) throw error;
    // DB blip — keep the page available rather than blanking the site.
  }
}
