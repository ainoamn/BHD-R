import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { PortalSpaceChooser } from '@/components/portal-space-chooser';
import { parsePortalSpacePref, PORTAL_SPACE_COOKIE } from '@/lib/portal-space-pref';
import { privatePortalRobots } from '@/lib/seo';
import { getViewer } from '@/lib/viewer';

export const metadata: Metadata = {
  robots: privatePortalRobots,
  title: 'مساحتي | Workspace',
};

export default async function PortalRouter({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { assertPublicSitePage } = await import('@/lib/site-page-gate');
  await assertPublicSitePage('portal');
  const viewer = await getViewer();
  if (!viewer) redirect(`/${locale}/login`);

  if (!viewer.portals.length) redirect(`/${locale}/login?error=no_access`);

  const loc = locale === 'en' ? 'en' : 'ar';
  const preferred = parsePortalSpacePref((await cookies()).get(PORTAL_SPACE_COOKIE)?.value);
  const { readSitePagesPublic, viewerCanPreviewDisabledPages } = await import('@/lib/site-control-neon');
  const { readClaims } = await import('@/lib/portal-ops-data');
  const [pagesView, previewPages] = await Promise.all([
    readSitePagesPublic().catch(() => null),
    readClaims().then((claims) => viewerCanPreviewDisabledPages(claims)).catch(() => false),
  ]);

  return (
    <PortalSpaceChooser
      locale={loc}
      viewer={viewer}
      preferred={preferred && viewer.portals.includes(preferred) ? preferred : null}
      pages={pagesView?.pages ?? {}}
      previewPages={previewPages}
    />
  );
}
