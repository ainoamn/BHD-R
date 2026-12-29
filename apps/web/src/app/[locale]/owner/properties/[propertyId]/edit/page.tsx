import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { notFound, redirect } from 'next/navigation';
import { EmptyState } from '@bhd-r/ui';
import { getTranslations } from 'next-intl/server';
import { PropertyWizard } from '@/components/property-wizard';
import { PropertyUtilityAccountsEditor } from '@/components/property-utility-accounts-editor';
import type { ManagedProperty } from '@/components/property-detail-manager';
import { ensureOwnerPartyId, hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { loadManagedPropertyFromNeon } from '@/lib/load-property-neon';
import { listOwnerPartyOptions } from '@/lib/owner-parties';
import type { PropertyStaySettingsUnit } from '@/lib/property-stay-settings';
import { loadPropertyStaySettingsOnNeon } from '@/lib/stay-setup-neon';
import { readSessionClaimsFromCookies } from '@/lib/stay-setup-session';
import { isStaysPlatformEnabled } from '@/lib/stays-flags';
import { ApiError, apiFetch } from '@/lib/server-api';
import { requirePortal, requirePortalPath } from '@/lib/viewer';

async function Page({ params }: { params: Promise<{ locale: string; propertyId: string }> }) {
  const { locale: rawLocale, propertyId } = await params;
  const locale = rawLocale === 'en' ? 'en' : 'ar';
  if (propertyId === 'new') redirect(`/${locale}/owner/properties/new`);
  const viewer = await requirePortal(locale, 'owner');
  await requirePortalPath('owner', '/properties/edit');
  const t = await getTranslations();
  if (!viewer.organizationId) return <EmptyState title={t('Portal.noData')} />;

  let property: ManagedProperty | null = null;

  if (hasDatabaseUrl()) {
    property = await loadManagedPropertyFromNeon(viewer.organizationId, propertyId, {
      userId: viewer.id,
      partyId: viewer.partyId,
    }).catch(() => null);
  }

  if (!property) {
    try {
      property = await apiFetch<ManagedProperty>(
        `/v1/portfolio/properties/${encodeURIComponent(propertyId)}`,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) notFound();
    }
  }

  if (!property) notFound();

  const partyId = await ensureOwnerPartyId({
    userId: viewer.id,
    organizationId: viewer.organizationId,
    displayName: viewer.displayName,
    email: viewer.email?.trim() || `${viewer.id}@identity.bhd-om.local`,
    partyId: viewer.partyId,
  });
  const ownerPartyOptions = await listOwnerPartyOptions(viewer.organizationId).catch(() => [
    { id: partyId, displayName: viewer.displayName, type: 'person' },
  ]);

  const currentOwner =
    property.ownership.find((row) => !row.endsOn)?.partyId ??
    property.ownership[0]?.partyId ??
    partyId;

  let staySettings: PropertyStaySettingsUnit[] | undefined;
  if (hasDatabaseUrl() && isStaysPlatformEnabled()) {
    const claims = await readSessionClaimsFromCookies().catch(() => null);
    if (claims?.organizationId) {
      staySettings = await loadPropertyStaySettingsOnNeon(claims, property.id).catch(
        () => undefined,
      );
    }
  }

  return (
    <>
      <PropertyUtilityAccountsEditor
        locale={locale}
        portal="owner"
        propertyId={property.id}
        allowExtra
        title={locale === 'ar' ? 'حسابات الكهرباء والماء والإنترنت' : 'Electricity, water, and internet accounts'}
      />
      <PropertyWizard
        ownerPartyId={currentOwner}
        ownerPartyOptions={ownerPartyOptions}
        portal="owner"
        mode="edit"
        propertyId={property.id}
        initialProperty={property}
        {...(staySettings ? { staySettings } : {})}
      />
    </>
  );
}

export default persistentPortalPage('/owner/properties/[propertyId]/edit', Page);
