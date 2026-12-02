'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BadgeChips } from '@/components/badges/badge-chips';
import { IdentityAvatar, VerifiedMark } from '@/components/identity/verified-mark';
import { Link } from '@/i18n/navigation';
import { arPlural, contactRoleLabel, type ContactSummary } from '@/lib/contacts-shared';
import type { PortalRole } from '@/lib/types';

type Filter = 'all' | 'owner' | 'tenant' | 'supplier' | 'lawyer' | 'other';

const FILTERS: { key: Filter; ar: string; en: string }[] = [
  { key: 'all', ar: 'الكل', en: 'All' },
  { key: 'owner', ar: 'الملاك', en: 'Owners' },
  { key: 'tenant', ar: 'المستأجرون', en: 'Tenants' },
  { key: 'supplier', ar: 'المورّدون', en: 'Suppliers' },
  { key: 'lawyer', ar: 'المحامون', en: 'Lawyers' },
  { key: 'other', ar: 'أخرى', en: 'Other' },
];

function isOwner(contact: ContactSummary) {
  return contact.properties > 0 || contact.roles.includes('owner');
}

function isTenant(contact: ContactSummary) {
  return contact.activeLeases > 0 || contact.roles.includes('tenant');
}

function matches(contact: ContactSummary, filter: Filter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'owner':
      return isOwner(contact);
    case 'tenant':
      return isTenant(contact);
    case 'supplier':
      return contact.roles.includes('supplier');
    case 'lawyer':
      return contact.roles.includes('lawyer');
    default:
      return (
        !isOwner(contact) &&
        !isTenant(contact) &&
        !contact.roles.includes('supplier') &&
        !contact.roles.includes('lawyer')
      );
  }
}

function statusLabel(status: string, ar: boolean): string {
  if (status === 'archived') return ar ? 'مؤرشف' : 'Archived';
  if (status === 'inactive') return ar ? 'غير نشط' : 'Inactive';
  return ar ? 'نشط' : 'Active';
}

function statusTone(status: string): string {
  if (status === 'active') return 'positive';
  if (status === 'archived') return 'neutral';
  return 'warning';
}

function typeLabel(type: ContactSummary['type'], ar: boolean): string {
  if (type === 'company') return ar ? 'شركة' : 'Company';
  return ar ? 'فرد' : 'Person';
}

function summaryBits(contact: ContactSummary, ar: boolean): string[] {
  const bits: string[] = [];
  if (contact.properties) {
    bits.push(
      ar
        ? `${contact.properties} ${arPlural(contact.properties, 'عقار', 'عقارات')}`
        : `${contact.properties} propert${contact.properties === 1 ? 'y' : 'ies'}`,
    );
  }
  if (contact.activeLeases) {
    bits.push(
      ar
        ? `${contact.activeLeases} إيجار ساري`
        : `${contact.activeLeases} active lease${contact.activeLeases === 1 ? '' : 's'}`,
    );
  }
  if (contact.contracts) {
    bits.push(
      ar
        ? `${contact.contracts} ${arPlural(contact.contracts, 'عقد', 'عقود')}`
        : `${contact.contracts} contracts`,
    );
  }
  if (contact.openLegal) {
    bits.push(
      ar
        ? `${contact.openLegal} قضية مفتوحة`
        : `${contact.openLegal} open case${contact.openLegal === 1 ? '' : 's'}`,
    );
  }
  return bits;
}

function RolesCell({ contact, ar }: { contact: ContactSummary; ar: boolean }) {
  const gaps = contact.ownerGaps ?? 0;
  return (
    <span className="contact-card__roles contact-card__roles--table">
      {gaps ? (
        <span className="contact-role contact-role--gaps">
          {ar
            ? `${gaps} ${gaps === 1 ? 'حقل ناقص' : 'حقول ناقصة'}`
            : `${gaps} missing field${gaps === 1 ? '' : 's'}`}
        </span>
      ) : null}
      {contact.properties > 0 && !contact.roles.includes('owner') ? (
        <span className="contact-role contact-role--owner">{contactRoleLabel('owner', ar)}</span>
      ) : null}
      {contact.roles.map((role) => (
        <span key={role} className={`contact-role contact-role--${role}`}>
          {contactRoleLabel(role, ar)}
        </span>
      ))}
      {contact.member ? (
        <span className="contact-role contact-role--member">
          {ar ? 'عضو بالفريق' : 'Team member'}
        </span>
      ) : null}
    </span>
  );
}

/** Address book as an ops-style register table (same density as properties). */
export function ContactsBoard({
  portal,
  locale,
  active,
}: {
  portal: PortalRole;
  locale: 'ar' | 'en';
  active: boolean;
}) {
  const ar = locale === 'ar';
  const searchParams = useSearchParams();
  const focusId = searchParams.get('focus')?.trim() || null;
  const gapsOwner = searchParams.get('gaps') === 'owner';
  const [contacts, setContacts] = useState<ContactSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>(gapsOwner ? 'owner' : 'all');
  const focusRef = useRef<HTMLTableRowElement | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/portal/contacts', {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(String(response.status));
      setContacts(((await response.json()) as { contacts: ContactSummary[] }).contacts);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void load();
    const onRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ section?: string }>).detail;
      if (!detail || detail.section === 'contacts') void load();
    };
    window.addEventListener('bhd-r-ops-refresh', onRefresh);
    return () => window.removeEventListener('bhd-r-ops-refresh', onRefresh);
  }, [active, load]);

  useEffect(() => {
    if (gapsOwner) setFilter('owner');
  }, [gapsOwner]);

  useEffect(() => {
    if (!active || !focusId || !contacts) return;
    focusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [active, focusId, contacts]);

  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const filtered = (contacts ?? []).filter(
      (contact) =>
        matches(contact, filter) &&
        (!needle ||
          [contact.displayName, contact.email, contact.phone]
            .filter(Boolean)
            .some((value) => value!.toLowerCase().includes(needle))),
    );
    if (!gapsOwner) return filtered;
    return [...filtered].sort((a, b) => {
      const gapDiff = (b.ownerGaps ?? 0) - (a.ownerGaps ?? 0);
      if (gapDiff) return gapDiff;
      if (focusId) {
        if (a.id === focusId) return -1;
        if (b.id === focusId) return 1;
      }
      return 0;
    });
  }, [contacts, filter, needle, gapsOwner, focusId]);

  const incompleteOwners = (contacts ?? []).filter((contact) => (contact.ownerGaps ?? 0) > 0).length;

  return (
    <section className="contacts-board contacts-board--register" aria-label={ar ? 'دفتر العناوين' : 'Address book'}>
      <div className="contacts-board__tools">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={ar ? 'ابحث بالاسم أو الهاتف أو البريد' : 'Search name, phone or email'}
          aria-label={ar ? 'بحث في الأطراف' : 'Search parties'}
        />
        <div className="contacts-board__filters" role="group">
          {FILTERS.map((item) => {
            const count = (contacts ?? []).filter((contact) => matches(contact, item.key)).length;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={filter === item.key}
                className={filter === item.key ? 'is-active' : undefined}
                onClick={() => setFilter(item.key)}
              >
                {ar ? item.ar : item.en} <b>{count}</b>
              </button>
            );
          })}
        </div>
      </div>

      {incompleteOwners > 0 ? (
        <p className="contacts-board__gaps-banner" role="status">
          {ar
            ? `${incompleteOwners} ${incompleteOwners === 1 ? 'طرف مالك' : 'أطراف ملاك'} ببيانات ناقصة — الصفوف المعلّمة تحتاج استكمالاً.`
            : `${incompleteOwners} owner part${incompleteOwners === 1 ? 'y' : 'ies'} with incomplete details — marked rows need completion.`}
        </p>
      ) : null}

      {!contacts ? (
        <p className="contacts-board__empty" role={failed ? 'alert' : 'status'}>
          {failed
            ? ar
              ? 'تعذّر تحميل الأطراف. حاول مجدداً بعد قليل.'
              : 'Could not load parties. Try again shortly.'
            : ar
              ? 'جاري التحميل…'
              : 'Loading…'}
        </p>
      ) : shown.length ? (
        <>
          <div className="data-table-wrap ops-desktop-table contacts-board__table-wrap">
            <table className="data-table ops-table contacts-board__table">
              <thead>
                <tr>
                  <th scope="col">{ar ? 'الطرف' : 'Party'}</th>
                  <th scope="col">{ar ? 'النوع' : 'Type'}</th>
                  <th scope="col">{ar ? 'الأدوار' : 'Roles'}</th>
                  <th scope="col">{ar ? 'الهاتف' : 'Phone'}</th>
                  <th scope="col">{ar ? 'البريد' : 'Email'}</th>
                  <th scope="col">{ar ? 'الارتباط' : 'Links'}</th>
                  <th scope="col">{ar ? 'الحالة' : 'Status'}</th>
                  <th scope="col">
                    <span className="sr-only">{ar ? 'فتح' : 'Open'}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((contact) => {
                  const gaps = contact.ownerGaps ?? 0;
                  const focused = Boolean(focusId && contact.id === focusId);
                  const href = `/${portal}/contacts/${encodeURIComponent(contact.id)}${
                    gaps ? '?gaps=owner' : ''
                  }`;
                  const bits = summaryBits(contact, ar);
                  return (
                    <tr
                      key={contact.id}
                      ref={focused ? focusRef : undefined}
                      className={[
                        gaps ? 'contacts-board__row--gaps' : '',
                        focused ? 'is-focus' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <td>
                        <Link className="contacts-board__party" href={href}>
                          {contact.mark?.avatarUrl ? (
                            <IdentityAvatar
                              name={contact.displayName}
                              mark={contact.mark}
                              locale={locale}
                              size={32}
                              className="contact-card__avatar contact-card__avatar--table"
                            />
                          ) : (
                            <span className="contact-card__avatar contact-card__avatar--table" aria-hidden="true">
                              {contact.displayName.trim().charAt(0).toUpperCase() || '؟'}
                            </span>
                          )}
                          <span className="contacts-board__party-text">
                            <strong className="name-with-mark">
                              {contact.displayName}
                              <VerifiedMark verified={contact.mark?.verified} locale={locale} />
                              <BadgeChips
                                badges={contact.badges}
                                locale={locale}
                                size={16}
                                linked={false}
                              />
                            </strong>
                          </span>
                        </Link>
                      </td>
                      <td>{typeLabel(contact.type, ar)}</td>
                      <td>
                        <RolesCell contact={contact} ar={ar} />
                      </td>
                      <td>{contact.phone || '—'}</td>
                      <td className="contacts-board__email">{contact.email || '—'}</td>
                      <td>
                        {bits.length ? (
                          <span className="contacts-board__links">{bits.join(' · ')}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className={`ops-status ops-status--${statusTone(contact.status)}`}>
                          {statusLabel(contact.status, ar)}
                        </span>
                      </td>
                      <td>
                        <Link className="contacts-board__open" href={href}>
                          {ar ? 'عرض' : 'Open'}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="contacts-board__mobile" aria-label={ar ? 'قائمة الأطراف' : 'Parties list'}>
            {shown.map((contact) => {
              const gaps = contact.ownerGaps ?? 0;
              const focused = Boolean(focusId && contact.id === focusId);
              const href = `/${portal}/contacts/${encodeURIComponent(contact.id)}${
                gaps ? '?gaps=owner' : ''
              }`;
              const bits = summaryBits(contact, ar);
              return (
                <li key={contact.id}>
                  <Link
                    className={`contacts-board__mobile-row${gaps ? ' contacts-board__mobile-row--gaps' : ''}${
                      focused ? ' is-focus' : ''
                    }`}
                    href={href}
                  >
                    <span className="contacts-board__mobile-main">
                      <strong>{contact.displayName}</strong>
                      <RolesCell contact={contact} ar={ar} />
                      <span className="contacts-board__mobile-meta">
                        {[contact.phone, contact.email].filter(Boolean).join(' · ') ||
                          (ar ? 'لا توجد بيانات تواصل' : 'No contact details')}
                      </span>
                      {bits.length ? (
                        <span className="contacts-board__links">{bits.join(' · ')}</span>
                      ) : null}
                    </span>
                    <span className={`ops-status ops-status--${statusTone(contact.status)}`}>
                      {statusLabel(contact.status, ar)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="contacts-board__empty">
          {needle || filter !== 'all'
            ? ar
              ? 'لا توجد نتائج مطابقة.'
              : 'No matching parties.'
            : ar
              ? 'لا يوجد أطراف بعد. أضف طرفاً من زر «إضافة طرف».'
              : 'No parties yet. Add one with “Add party”.'}
        </p>
      )}
    </section>
  );
}
