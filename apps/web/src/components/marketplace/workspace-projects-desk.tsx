import { Link } from '@/i18n/navigation';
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
  const root = `/${portal}/projects`;
  const filtered =
    view === 'mine'
      ? projects.filter((row) => row.organizationId && row.organizationId === organizationId)
      : projects;

  return (
    <section className="marketplace-workspace">
      <header className="marketplace-workspace__head">
        <h1>{ar ? 'التطوير العقاري' : 'Real estate development'}</h1>
        <p>
          {ar
            ? 'أضف المشاريع وتابع وحداتها وحالتها من مساحة العمل، ثم تظهر في الدليل العام.'
            : 'Add and manage projects from the workspace; published projects appear in the public directory.'}
        </p>
      </header>
      <nav className="marketplace-workspace__tabs">
        <Link href={root} className={view === 'all' ? 'is-active' : undefined}>
          {ar ? 'المشاريع' : 'Projects'}
        </Link>
        <Link href={`${root}?view=mine`} className={view === 'mine' ? 'is-active' : undefined}>
          {ar ? 'مشاريعي' : 'My projects'}
        </Link>
        <Link href={`${root}/new`} className={view === 'new' ? 'is-active' : undefined}>
          {ar ? 'إضافة مشروع' : 'Add project'}
        </Link>
      </nav>
      {view === 'new' ? (
        <WorkspaceProjectCreateForm locale={locale} portal={portal} />
      ) : filtered.length === 0 ? (
        <p className="marketplace-workspace__meta">
          {ar ? 'لا توجد مشاريع في هذا القسم.' : 'No projects in this section.'}
        </p>
      ) : (
        <div className="marketplace-workspace__grid">
          {filtered.map((project) => (
            <article key={project.id} className="marketplace-workspace__card">
              <p className="marketplace-workspace__meta">{projectStatusLabel(project.status, ar)}</p>
              <h2>{ar ? project.titleAr : project.titleEn}</h2>
              <p className="marketplace-workspace__meta">{ar ? project.cityAr : project.cityEn}</p>
              <p className="marketplace-workspace__meta">
                {project.units.length} {ar ? 'وحدات' : 'units'}
              </p>
              <div className="marketplace-workspace__actions" style={{ marginTop: '0.7rem' }}>
                <Link className="button button--secondary button--small" href={`${root}/${project.id}`}>
                  {ar ? 'إدارة المشروع' : 'Manage project'}
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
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
  return (
    <section className="marketplace-workspace">
      <header className="marketplace-workspace__head">
        <h1>{ar ? project.titleAr : project.titleEn}</h1>
        <p>
          {ar ? project.cityAr : project.cityEn} · {projectStatusLabel(project.status, ar)}
        </p>
      </header>
      <div className="marketplace-workspace__panel">
        <p className="marketplace-workspace__meta">{ar ? project.descriptionAr : project.descriptionEn}</p>
        <p className="marketplace-workspace__meta">
          {ar ? 'التسليم' : 'Delivery'}: {project.deliveryDate}
        </p>
      </div>
      {canManage ? <WorkspaceProjectManageForm locale={locale} project={project} /> : null}
      <div className="marketplace-workspace__panel">
        <h2>{ar ? 'الوحدات' : 'Units'}</h2>
        {project.units.length === 0 ? (
          <p className="marketplace-workspace__meta">{ar ? 'لا توجد وحدات بعد.' : 'No units yet.'}</p>
        ) : (
          <table>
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
        )}
      </div>
      <Link className="button button--quiet" href={`/${portal}/projects`}>
        {ar ? 'العودة للمشاريع' : 'Back to projects'}
      </Link>
    </section>
  );
}
