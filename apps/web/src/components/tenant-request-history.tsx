'use client';

import React, { useId, useState } from 'react';
import {
  BilingualDescription,
  requestSubjectForLocale,
} from '@/components/request-description-translation';
import type { TenantBackground } from '@/lib/tenant-background-shared';
import { guideCategoryLabel, guidePriorityLabel } from '@/lib/tenant-request-guide';
import {
  OPEN_TENANT_REQUEST,
  tenantRequestStatusLabel,
  tenantRequestTypeLabel,
  type TenantRequestType,
} from '@/lib/tenant-requests-shared';

const PAGE_SIZE = 8;

export function TenantRequestHistory({
  requests,
  currentId,
  ar,
}: {
  requests: TenantBackground['requests'];
  currentId: string;
  ar: boolean;
}) {
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const id = useId();
  const [type, setType] = useState('all');
  const [status, setStatus] = useState<'all' | 'open' | 'closed'>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  const groupOf = (value: TenantRequestType) => (value.startsWith('cheque_') ? 'cheques' : value);
  const groups = new Map<string, number>();
  for (const request of requests) {
    const group = groupOf(request.type);
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  const open = requests.filter((request) => OPEN_TENANT_REQUEST.has(request.status)).length;
  const local = (arabic: string | null, english: string | null) =>
    (ar ? arabic || english : english || arabic) || '';
  const place = (request: TenantBackground['requests'][number]) =>
    [local(request.propertyAr, request.propertyEn), local(request.unitAr, request.unitEn)]
      .filter(Boolean)
      .join(' · ') || '—';
  const categoryOf = (request: TenantBackground['requests'][number]) =>
    request.category ? guideCategoryLabel(request.type, request.category, ar) : null;

  const search = query.trim().toLocaleLowerCase();
  const filtered = [...requests]
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
    .filter((request) => {
      if (type !== 'all' && groupOf(request.type) !== type) return false;
      const isOpen = OPEN_TENANT_REQUEST.has(request.status);
      if (status === 'open' && !isOpen) return false;
      if (status === 'closed' && isOpen) return false;
      if (!search) return true;
      return [
        request.reference,
        request.subject,
        request.description,
        tenantRequestTypeLabel(request.type, ar),
        categoryOf(request),
        place(request),
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase()
        .includes(search);
    });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  const date = (value: string) => {
    const parsed = new Date(value);
    if (!value || Number.isNaN(parsed.getTime())) return value || '—';
    return parsed.toLocaleDateString(ar ? 'ar-OM' : 'en-GB', {
      timeZone: 'Asia/Muscat',
      dateStyle: 'medium',
    });
  };

  return (
    <section className="tenant-history" aria-label={t('سجل الطلبات والبلاغات', 'Request and report history')}>
      <div className="tenant-history__toolbar">
        <div className="tenant-history__statuses" role="group" aria-label={t('تصفية حسب الحالة', 'Filter by status')}>
          {([
            ['all', t('الكل', 'All'), requests.length],
            ['open', t('المفتوحة', 'Open'), open],
            ['closed', t('المغلقة', 'Closed'), requests.length - open],
          ] as const).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={status === key}
              className={`button button--tiny ${status === key ? 'button--primary' : 'button--quiet'}`}
              onClick={() => {
                setStatus(key);
                setPage(0);
                setExpanded(null);
              }}
            >
              {label} ({count})
            </button>
          ))}
        </div>
        <div className="tenant-history__filters">
          <select
            className="input"
            aria-label={t('تصفية حسب النوع', 'Filter by type')}
            value={type}
            onChange={(event) => {
              setType(event.target.value);
              setPage(0);
              setExpanded(null);
            }}
          >
            <option value="all">{t('جميع الأنواع', 'All types')}</option>
            {[...groups].map(([group, count]) => (
              <option key={group} value={group}>
                {group === 'cheques'
                  ? t('طلبات الشيكات', 'Cheque requests')
                  : tenantRequestTypeLabel(group as TenantRequestType, ar)}{' '}
                ({count})
              </option>
            ))}
          </select>
          <input
            type="search"
            className="input"
            aria-label={t('بحث في سجل الطلبات', 'Search request history')}
            placeholder={t('بحث بالمرجع أو الموضوع أو العقار', 'Search reference, subject or property')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
              setExpanded(null);
            }}
          />
        </div>
      </div>

      {visible.length ? (
        <div className="tenant-history__table">
          <div className="tenant-history__grid tenant-history__head" aria-hidden="true">
            <span>{t('المرجع', 'Reference')}</span>
            <span>{t('الطلب أو البلاغ', 'Request or report')}</span>
            <span>{t('النوع', 'Type')}</span>
            <span>{t('العقار والوحدة', 'Property and unit')}</span>
            <span>{t('التاريخ', 'Date')}</span>
            <span>{t('الحالة', 'Status')}</span>
            <span />
          </div>
          <ul className="tenant-history__list">
            {visible.map((request, index) => {
              const isExpanded = expanded === request.id;
              const bodyId = `${id}-${index}`;
              const category = categoryOf(request);
              const tone =
                request.status === 'completed'
                  ? 'is-good'
                  : request.status === 'rejected'
                    ? 'is-bad'
                    : request.status === 'pending' || request.status === 'on_hold'
                      ? 'is-warn'
                      : '';
              return (
                <li
                  key={request.id}
                  className={[
                    request.id === currentId ? 'is-current' : '',
                    isExpanded ? 'is-expanded' : '',
                  ].filter(Boolean).join(' ')}
                >
                  <button
                    type="button"
                    className="tenant-history__grid tenant-history__row"
                    aria-expanded={isExpanded}
                    aria-controls={bodyId}
                    onClick={() => setExpanded(isExpanded ? null : request.id)}
                  >
                    <span className="tenant-history__reference">
                      <bdi dir="ltr">{request.reference}</bdi>
                      {request.id === currentId ? (
                        <small className="tenant-history__current">{t('الطلب الحالي', 'Current request')}</small>
                      ) : null}
                    </span>
                    <span className="tenant-history__subject">
                      <strong><bdi>{requestSubjectForLocale(request.subject, ar)}</bdi></strong>
                    </span>
                    <span className="tenant-history__type">
                      <span>{tenantRequestTypeLabel(request.type, ar)}</span>
                      {category ? <small>{category}</small> : null}
                    </span>
                    <span className="tenant-history__place">{place(request)}</span>
                    <span className="tenant-history__date">{date(request.createdAt)}</span>
                    <span className="tenant-history__status">
                      <span className={`tenant-background__badge ${tone}`}>
                        {tenantRequestStatusLabel(request.status, ar)}
                      </span>
                    </span>
                    <span className="tenant-history__action">
                      {isExpanded ? t('إخفاء', 'Hide') : t('عرض', 'View')}
                      <span aria-hidden="true">{isExpanded ? ' ▴' : ' ▾'}</span>
                    </span>
                  </button>
                  <div id={bodyId} className="tenant-history__body" hidden={!isExpanded}>
                    {isExpanded ? (
                      <>
                        <dl>
                          <div>
                            <dt>{t('العقار والوحدة', 'Property and unit')}</dt>
                            <dd>{place(request)}</dd>
                          </div>
                          <div>
                            <dt>{t('الأولوية', 'Priority')}</dt>
                            <dd>{guidePriorityLabel(request.priority, ar)}</dd>
                          </div>
                          <div>
                            <dt>{t('تاريخ الطلب', 'Request date')}</dt>
                            <dd>{date(request.createdAt)}</dd>
                          </div>
                        </dl>
                        <div className="tenant-history__description">
                          <strong>{t('وصف الطلب', 'Description')}</strong>
                          {request.description ? (
                            <div className="tenant-request__text request-detail-description">
                              <BilingualDescription text={request.description} />
                            </div>
                          ) : (
                            <p>{t('لا يوجد وصف.', 'No description.')}</p>
                          )}
                        </div>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <div className="tenant-history__empty">
          {requests.length
            ? t('لا توجد طلبات تطابق البحث أو التصفية.', 'No requests match the search or filters.')
            : t('لا توجد طلبات.', 'No requests.')}
          {requests.length ? (
            <button
              type="button"
              className="button button--quiet button--tiny"
              onClick={() => {
                setType('all');
                setStatus('all');
                setQuery('');
                setPage(0);
              }}
            >
              {t('مسح التصفية', 'Clear filters')}
            </button>
          ) : null}
        </div>
      )}

      {filtered.length ? (
        <div className="tenant-history__footer">
          <span>
            {t(
              `عرض ${currentPage * PAGE_SIZE + 1}–${currentPage * PAGE_SIZE + visible.length} من ${filtered.length}`,
              `Showing ${currentPage * PAGE_SIZE + 1}–${currentPage * PAGE_SIZE + visible.length} of ${filtered.length}`,
            )}
            {' · '}
            {t('الأحدث أولاً', 'Newest first')}
          </span>
          {pages > 1 ? (
            <div>
              <button
                type="button"
                className="button button--quiet button--tiny"
                disabled={currentPage === 0}
                onClick={() => {
                  setPage(currentPage - 1);
                  setExpanded(null);
                }}
              >
                {t('السابق', 'Previous')}
              </button>
              <span>{currentPage + 1} / {pages}</span>
              <button
                type="button"
                className="button button--quiet button--tiny"
                disabled={currentPage >= pages - 1}
                onClick={() => {
                  setPage(currentPage + 1);
                  setExpanded(null);
                }}
              >
                {t('التالي', 'Next')}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
