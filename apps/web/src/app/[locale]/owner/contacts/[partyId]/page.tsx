import { notFound } from 'next/navigation';
import { ContactWorkspace } from '@/components/contact-workspace';
import { loadPartyBadges } from '@/lib/badges-neon';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { readContact } from '@/lib/contacts-neon';
import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { readClaims } from '@/lib/portal-ops-data';
import { requirePortal } from '@/lib/viewer';

async function Page({ params }: { params: Promise<{ locale: string; partyId: string }> }) {
  const { locale: rawLocale, partyId } = await params;
  const locale = rawLocale === 'en' ? 'en' : 'ar';
  await requirePortal(locale, 'owner');
  if (!hasDatabaseUrl() || !/^[0-9a-f-]{36}$/i.test(partyId)) notFound();
  const claims = await readClaims();
  if (!claims) notFound();
  const [detail, badgeSubjects] = await Promise.all([
    readContact(claims, partyId).catch(() => null),
    loadPartyBadges(claims, partyId, locale).catch(() => []),
  ]);
  if (!detail) notFound();
  return (
    <ContactWorkspace
      initial={detail}
      initialBadges={badgeSubjects}
      locale={locale}
      portal="owner"
    />
  );
}

export default persistentPortalPage('/owner/contacts/[partyId]', Page);
