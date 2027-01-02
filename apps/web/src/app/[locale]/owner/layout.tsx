import type { Metadata } from 'next';
import { PortalShell } from '@/components/portal-shell';
import { privatePortalRobots } from '@/lib/seo';
import '../../portal-adaptive.css';
import '../../portal-dashboard-modern.css';
import '../../badges-verification.css';
import '../../accounting-hub.css';
import '../../rent-documents.css';
import '../../auctions-projects.css';
import '../../marketplace.css';
import '../../marketplace-workspace.css';
import '../../portal-density.css';

export const metadata: Metadata = {
  robots: privatePortalRobots,
};

export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <PortalShell locale={locale} portal="owner">
      {children}
    </PortalShell>
  );
}
