'use client';

import { useMemo, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { formatOmr } from '@/lib/auctions-catalogue';
import {
  projectStatusLabel,
  type DevelopmentProject,
  type ProjectStatus,
} from '@/lib/development-projects-catalogue';

export function WorkspaceProjectList({
  locale,
  portal,
  projects,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  projects: DevelopmentProject[];
}) {
  const ar = locale === 'ar';
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | ProjectStatus>('all');
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return projects
      .filter((project) => (status === 'all' ? true : project.status === status))
      .filter((project) => {
        if (!needle) return true;
        return `${project.titleAr} ${project.titleEn} ${project.cityAr} ${project.cityEn}`
          .toLowerCase()
          .includes(needle);
      });
  }, [projects, q, status]);

  return (
    <div className="marketplace-desk__board">
      <div className="ap-tools">
        <input
          type="search"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder={ar ? 'ابحث عن مشروع أو مدينة…' : 'Search project or city…'}
          aria-label={ar ? 'بحث المشاريع' : 'Search projects'}
        />
        <div className="ap-seg" role="group" aria-label={ar ? 'حالة المشروع' : 'Project status'}>
          {(
            [
              ['all', ar ? 'الكل' : 'All'],
              ['selling', ar ? 'للبيع' : 'Selling'],
              ['planned', ar ? 'مخطط' : 'Planned'],
              ['delivered', ar ? 'مُسلَّم' : 'Delivered'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={status === id ? 'is-active' : undefined}
              onClick={() => setStatus(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="ap-count">
        {ar ? `${filtered.length} مشروع في هذا القسم` : `${filtered.length} projects in this section`}
      </p>
      {filtered.length === 0 ? (
        <p className="pmh-empty">{ar ? 'لا توجد مشاريع مطابقة.' : 'No matching projects.'}</p>
      ) : (
        <div className="ap-list">
          {filtered.map((project) => {
            const available = project.units.filter((unit) => unit.status === 'available').length;
            const prices = project.units.map((unit) => unit.priceOmr);
            const from = prices.length ? Math.min(...prices) : 0;
            return (
              <Link
                key={project.id}
                href={`/${portal}/projects/${project.id}`}
                className="ap-row"
                prefetch
              >
                <div className="ap-row__cover" style={{ background: project.coverGradient }} aria-hidden>
                  {projectStatusLabel(project.status, ar)}
                </div>
                <div className="ap-row__main">
                  <h3>{ar ? project.titleAr : project.titleEn}</h3>
                  <p className="ap-row__meta">{ar ? project.cityAr : project.cityEn}</p>
                  <p className="ap-row__meta">
                    {ar ? 'التسليم' : 'Delivery'}: {project.deliveryDate}
                    {` · ${project.units.length} ${ar ? 'وحدات' : 'units'}`}
                    {available ? ` · ${available} ${ar ? 'متاحة' : 'available'}` : ''}
                  </p>
                </div>
                <div className="ap-row__side">
                  <p className="ap-row__price">
                    {from > 0 ? formatOmr(from, locale) : ar ? 'حسب الوحدة' : 'Per unit'}
                  </p>
                  <p className="ap-row__timer">{ar ? 'إدارة المشروع' : 'Manage project'}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
