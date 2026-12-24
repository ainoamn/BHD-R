import { Link } from '@/i18n/navigation';
import { Icon } from '@/components/pmh-icon';
import { MarketplaceDeskShell } from '@/components/marketplace/marketplace-desk-nav';
import { WorkspaceProjectList } from '@/components/marketplace/workspace-project-list';
import {
  projectStatusLabel,
  unitStatusLabel,
  type DevelopmentProject,
} from '@/lib/development-projects-catalogue';
import { formatOmr } from '@/lib/auctions-catalogue';
import {
  WorkspaceProjectCreateForm,
  WorkspaceProjectManageForm,
} from '@/components/marketplace/workspace-project-forms';

export function WorkspaceProjectsDesk({
  locale,
  portal,
  projects,
  view,
  organizationId,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  projects: DevelopmentProject[];
  view: 'all' | 'mine' | 'new';
  organizationId: string | null;
}) {
  const ar = locale === 'ar';
  const filtered =
    view === 'mine'
      ? projects.filter((row) => row.organizationId && row.organizationId === organizationId)
      : projects;
  const selling = projects.filter((row) => row.status === 'selling').length;
  const mine = projects.filter((row) => row.organizationId && row.organizationId === organizationId).length;
  const units = projects.reduce((sum, row) => sum + row.units.length, 0);
  const available = projects.reduce(
    (sum, row) => sum + row.units.filter((unit) => unit.status === 'available').length,
    0,
  );

  return (
    <MarketplaceDeskShell
      locale={locale}
      portal={portal}
      section={view === 'mine' ? 'projects-mine' : view === 'new' ? 'projects-new' : 'projects-all'}
      title={
        view === 'new'
          ? ar
            ? 'إضافة مشروع'
            : 'Add project'
          : view === 'mine'
            ? ar
              ? 'مشاريعي'
              : 'My projects'
            : ar
              ? 'التطوير العقاري'
              : 'Real estate development'
      }
      intro={
        view === 'new'
          ? ar
            ? 'أضف مشروعاً ووحدته الأولى ليظهر في دليل التطوير العام.'
            : 'Add a project and its first unit so it appears in the public development directory.'
          : ar
            ? 'تابع المشاريع ووحداتها كما في دليل التطوير، وأدر مشاريع منظمتك من هنا.'
            : 'Follow projects and units as in the development directory, and manage your organisation’s projects here.'
      }
    >
      {view !== 'new' ? (
        <section className="marketplace-desk__kpis" aria-label={ar ? 'ملخص المشاريع' : 'Project summary'}>
          <article>
            <strong>{projects.length}</strong>
            <span>{ar ? 'المشاريع' : 'Projects'}</span>
            <small>{ar ? 'في الدليل' : 'In the directory'}</small>
          </article>
          <article>
            <strong>{selling}</strong>
            <span>{ar ? 'للبيع' : 'Selling'}</span>
            <small>{ar ? 'وحدات معروضة' : 'Units on offer'}</small>
          </article>
          <article>
            <strong>{available}</strong>
            <span>{ar ? 'وحدات متاحة' : 'Available units'}</span>
            <small>{ar ? `من أصل ${units}` : `of ${units}`}</small>
          </article>
          <article>
            <strong>{mine}</strong>
            <span>{ar ? 'مشاريعي' : 'Mine'}</span>
            <small>{ar ? 'منظمتك' : 'Your organisation'}</small>
          </article>
        </section>
      ) : null}
      {view === 'new' ? (
        <WorkspaceProjectCreateForm locale={locale} portal={portal} />
      ) : (
        <WorkspaceProjectList locale={locale} portal={portal} projects={filtered} />
      )}
    </MarketplaceDeskShell>
  );
}

export function WorkspaceProjectDetailDesk({
  locale,
  portal,
  project,
  canManage,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  project: DevelopmentProject;
  canManage: boolean;
}) {
  const ar = locale === 'ar';
  const available = project.units.filter((unit) => unit.status === 'available').length;
  return (
    <MarketplaceDeskShell
      locale={locale}
      portal={portal}
      section="project-detail"
      title={ar ? project.titleAr : project.titleEn}
      intro={`${ar ? project.cityAr : project.cityEn} · ${projectStatusLabel(project.status, ar)}`}
    >
      <div
        className="marketplace-desk__cover"
        style={{ background: project.coverGradient }}
      >
        <h2>{ar ? project.titleAr : project.titleEn}</h2>
        <p>
          {ar ? 'التسليم' : 'Delivery'} {project.deliveryDate} · {available}{' '}
          {ar ? 'وحدات متاحة' : 'available units'}
        </p>
      </div>
      <section className="pmh-card">
        <header className="pmh-card__head">
          <h2>
            <span className="pmh-card__icon">
              <Icon name="home" />
            </span>
            {ar ? 'عن المشروع' : 'About the project'}
          </h2>
          <Link className="pmh-card__link" href={`/projects/${project.id}`}>
            {ar ? 'الصفحة العامة' : 'Public page'}
          </Link>
        </header>
        <p className="marketplace-desk__hint">{ar ? project.descriptionAr : project.descriptionEn}</p>
      </section>
      {canManage ? <WorkspaceProjectManageForm locale={locale} project={project} /> : null}
      <section className="pmh-card">
        <header className="pmh-card__head">
          <h2>
            <span className="pmh-card__icon">
              <Icon name="list" />
            </span>
            {ar ? 'الوحدات' : 'Units'}
          </h2>
        </header>
        {project.units.length === 0 ? (
          <p className="pmh-empty">{ar ? 'لا توجد وحدات بعد.' : 'No units yet.'}</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{ar ? 'النوع' : 'Type'}</th>
                  <th>{ar ? 'المساحة' : 'Area'}</th>
                  <th>{ar ? 'السعر' : 'Price'}</th>
                  <th>{ar ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {project.units.map((unit) => (
                  <tr key={unit.id}>
                    <td>{ar ? unit.typeAr : unit.typeEn}</td>
                    <td>{unit.area} m²</td>
                    <td>{formatOmr(unit.priceOmr, locale)}</td>
                    <td>{unitStatusLabel(unit.status, ar)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <div className="marketplace-desk__actions">
        <Link className="button button--quiet" href={`/${portal}/projects`}>
          {ar ? 'العودة للمشاريع' : 'Back to projects'}
        </Link>
      </div>
    </MarketplaceDeskShell>
  );
}
