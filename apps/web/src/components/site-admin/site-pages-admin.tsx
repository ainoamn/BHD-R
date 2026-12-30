'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { browserNextMutation } from '@/lib/api';
import {
  SITE_PAGE_EXTRAS,
  SITE_PAGE_GROUPS,
  SITE_PAGE_META,
  type SitePageId,
  type SitePagesView,
} from '@/lib/site-control-shared';
import { adminErrorText, adminGet, type AdminNotice } from './admin-fetch';
import {
  SiteAdminBanner,
  SiteAdminFailed,
  SiteAdminLoading,
  SiteAdminPage,
  SiteAdminSurface,
} from './site-admin-page';

function pageToggle(
  id: SitePageId,
  pages: Record<SitePageId, boolean>,
  setPages: (update: (current: Record<SitePageId, boolean> | null) => Record<SitePageId, boolean> | null) => void,
  ar: boolean,
  locked: boolean,
) {
  const meta = SITE_PAGE_META[id];
  return (
    <label>
      <input
        type="checkbox"
        checked={pages[id]}
        disabled={locked}
        onChange={(event) =>
          setPages((current) => (current ? { ...current, [id]: event.target.checked } : current))
        }
      />
      <span>
        <strong>{ar ? meta.ar : meta.en}</strong>
        <small>
          <code>{meta.path}</code>
          {locked ? (ar ? ' — دائماً متاح' : ' — always on') : null}
        </small>
      </span>
    </label>
  );
}

/** Toggle public marketing / catalogue pages on or off. */
export function SitePagesAdmin({
  locale,
  embedded = false,
}: {
  locale: 'ar' | 'en';
  embedded?: boolean;
}) {
  const ar = locale === 'ar';
  const [pages, setPages] = useState<Record<SitePageId, boolean> | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const title = ar ? 'صفحات الموقع' : 'Site pages';
  const lead = ar
    ? 'أوقف صفحة رئيسية أو أحد خياراتها الفرعية فتختفي من القائمة. يمكنك أنت ومدراء الموقع فتح الرابط مباشرة عند الحاجة.'
    : 'Turn off a main page or one of its submenu entries and it leaves the menu. You and site managers can still open the direct link when needed.';

  useEffect(() => {
    let live = true;
    adminGet<SitePagesView>('/api/site-admin/site-pages')
      .then((data) => live && setPages(data.pages))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const wrap = (body: ReactNode, actions?: ReactNode) =>
    embedded ? (
      <div className="sa-hub__pages">
        {actions}
        {body}
      </div>
    ) : (
      <SiteAdminPage locale={locale} title={title} lead={lead} actions={actions}>
        {body}
      </SiteAdminPage>
    );

  if (failed) {
    return wrap(
      <SiteAdminFailed
        locale={locale}
        messageAr="تعذّر تحميل صفحات الموقع."
        messageEn="Could not load site pages."
      />,
    );
  }
  if (!pages) {
    return wrap(<SiteAdminLoading locale={locale} />);
  }

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      const data = await browserNextMutation<SitePagesView>('/api/site-admin/site-pages', {
        method: 'PUT',
        body: JSON.stringify({ pages }),
      });
      setPages(data.pages);
      setNotice({ tone: 'success', text: ar ? 'حُفظت الصفحات.' : 'Pages saved.' });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: adminErrorText(error, ar, 'تعذّر الحفظ.', 'Could not save.'),
      });
    } finally {
      setBusy(false);
    }
  }

  return wrap(
    <>
      <SiteAdminBanner notice={notice} />
      <SiteAdminSurface
        title={ar ? 'الصفحات العامة' : 'Public pages'}
        {...(embedded ? { hint: lead } : {})}
      >
        <div className="sa-page-drops">
          {SITE_PAGE_GROUPS.map((group) => {
            const open = Boolean(openGroups[group.id]);
            const offCount = group.children.filter((id) => !pages[id]).length;
            return (
              <section key={group.id} className={pages[group.id] ? 'sa-page-drop' : 'sa-page-drop is-off'}>
                <div className="sa-page-drop__head">
                  {pageToggle(group.id, pages, setPages, ar, false)}
                  {group.children.length ? (
                    <button
                      type="button"
                      className="sa-page-drop__toggle"
                      aria-expanded={open}
                      onClick={() =>
                        setOpenGroups((current) => ({ ...current, [group.id]: !current[group.id] }))
                      }
                    >
                      <span>
                        {group.children.length} {ar ? 'خيارات' : 'items'}
                        {offCount ? ` · ${offCount} ${ar ? 'متوقف' : 'off'}` : ''}
                      </span>
                      <span aria-hidden="true">{open ? '▴' : '▾'}</span>
                    </button>
                  ) : null}
                </div>
                {group.children.length && open ? (
                  <ul className="sa-page-drop__body">
                    {group.children.map((id) => (
                      <li key={id} className={pages[id] && pages[group.id] ? '' : 'is-off'}>
                        {pageToggle(id, pages, setPages, ar, false)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            );
          })}
          <section className="sa-page-drop">
            <div className="sa-page-drop__head">
              <strong>{ar ? 'صفحات أخرى' : 'Other pages'}</strong>
              <button
                type="button"
                className="sa-page-drop__toggle"
                aria-expanded={Boolean(openGroups.extras)}
                onClick={() => setOpenGroups((current) => ({ ...current, extras: !current.extras }))}
              >
                <span aria-hidden="true">{openGroups.extras ? '▴' : '▾'}</span>
              </button>
            </div>
            {openGroups.extras ? (
              <ul className="sa-page-drop__body">
                {SITE_PAGE_EXTRAS.map((id) => {
                  const locked = id === 'login' || id === 'portal';
                  return (
                    <li key={id} className={pages[id] ? '' : 'is-off'}>
                      {pageToggle(id, pages, setPages, ar, locked)}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        </div>
      </SiteAdminSurface>
    </>,
    <button
      type="button"
      className="button button--primary"
      disabled={busy}
      onClick={() => void save()}
    >
      {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ar ? 'حفظ' : 'Save'}
    </button>,
  );
}
