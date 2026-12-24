import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import '../../auctions-projects.css';
import {
  PROJECT_TABS,
  SectionShell,
} from '@/components/marketplace/section-shell';
import { MarketplaceRoleFlow } from '@/components/marketplace/marketplace-role-flow';
import { ProjectsBrowse } from '@/components/projects/projects-browse';
import { loadLiveProjects } from '@/lib/marketplace-live';
import { bilingualAlternates } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const ar = locale !== 'en';
  return {
    title: ar ? 'التطوير العقاري' : 'Real estate development',
    description: ar
      ? 'مشاريع تطوير عقاري من بن حمود — وحدات قيد البيع ومراحل تنفيذ وخطط دفع.'
      : 'Bin Hamood development projects — units for sale, milestones and payment plans.',
    alternates: bilingualAlternates(locale, '/projects'),
  };
}

export default async function ProjectsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  const ar = locale === 'ar';
  setRequestLocale(locale);
  const { assertPublicSitePage } = await import('@/lib/site-page-gate');
  await assertPublicSitePage('projects');

  return (
    <SectionShell
      locale={locale}
      brand="BHD R"
      title={ar ? 'التطوير العقاري' : 'Real estate development'}
      lead={
        ar
          ? 'المالك يعرض المشروع، والعميل يطّلع على الوحدات والخطط من الدليل العام.'
          : 'The owner publishes the project, and the client reviews units and plans in the public directory.'
      }
      tabs={PROJECT_TABS('projects')}
    >
      <MarketplaceRoleFlow locale={locale} kind="project" />
      <ProjectsBrowse locale={locale} projects={await loadLiveProjects()} />
    </SectionShell>
  );
}
