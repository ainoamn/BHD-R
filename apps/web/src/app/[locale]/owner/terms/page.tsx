import { BookingTermsOverview } from '@/components/booking-terms-overview';
import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { requirePortalPath } from '@/lib/viewer';

/**
 * Fallback RSC for hard refresh / non-soft clients. Soft-nav paints TermsWorkspaceClient
 * in PortalMainSlot (seeded from PortalShell) and hides this children tree.
 */
async function Page({ params }: { params: Promise<{ locale: string }> }) {
  await requirePortalPath('owner', '/terms');
  const { locale: rawLocale } = await params;
  return <BookingTermsOverview locale={rawLocale === 'en' ? 'en' : 'ar'} portal="owner" />;
}

export default persistentPortalPage('/owner/terms', Page);
