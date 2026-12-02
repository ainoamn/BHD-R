'use client';

import { useCallback, useEffect, useState } from 'react';
import { BadgeEmblem } from '@/components/badges/badge-emblem';
import { Link } from '@/i18n/navigation';
import { browserNextMutation } from '@/lib/api';
import { dateText, errorText, getJson } from '@/lib/badges-client';
import { LEVEL_LABELS, SUBJECT_LABELS, TIER_LABELS, type SubjectBadges } from '@/lib/badges-shared';

type Locale = 'ar' | 'en';

/** One subject's badges: what it holds, how close it is to the rest, and AI tips to get there. */
export function SubjectBadgesView({
  data,
  locale,
  portal,
  showSubject = false,
}: {
  data: SubjectBadges;
  locale: Locale;
  portal: string;
  showSubject?: boolean;
}) {
  const ar = locale === 'ar';
  const [tips, setTips] = useState<string[] | null>(null);
  const [coaching, setCoaching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const held = data.awards.filter((award) => award.status === 'active');
  const pending = data.awards.filter((award) => award.status === 'pending');
  const next = data.progress
    .filter((item) => !item.held)
    .sort((a, b) => b.progress - a.progress)
    .slice(0, 4);

  const coach = async () => {
    setCoaching(true);
    setError(null);
    try {
      const result = await browserNextMutation<{ ar: string[]; en: string[] }>(
        '/api/portal/badges/subject',
        {
          method: 'POST',
          body: JSON.stringify({ type: data.subjectType, id: data.subjectId }),
        },
      );
      setTips(ar ? result.ar : result.en);
    } catch (caught) {
      setError(errorText(caught, ar));
    } finally {
      setCoaching(false);
    }
  };

  return (
    <div className="subject-badges">
      {showSubject ? (
        <h3 className="subject-badges__as">
          {ar
            ? `بصفته ${SUBJECT_LABELS[data.subjectType].ar}`
            : `As ${SUBJECT_LABELS[data.subjectType].en}`}
        </h3>
      ) : null}

      <div className="badge-template badge-template--held">
        <header className="badge-template__head">
          <h4>{ar ? 'الشارات الحالية' : 'Held badges'}</h4>
          <span className="badge-template__count">
            {held.length
              ? ar
                ? `${held.length} شارة`
                : `${held.length} badge${held.length === 1 ? '' : 's'}`
              : ar
                ? 'لا يحمل شارات حالياً'
                : 'None held yet'}
          </span>
        </header>
        {held.length ? (
          <ul className="subject-badges__held">
            {held.map((award) => (
              <li key={award.id}>
                <Link
                  href={`/${portal}/badges/awards/${award.id}`}
                  className="subject-badges__award"
                >
                  <BadgeEmblem
                    tier={award.tier}
                    level={award.level}
                    icon={award.icon}
                    size={36}
                    title={ar ? award.badgeNameAr : award.badgeNameEn}
                  />
                  <span>
                    <strong>{ar ? award.badgeNameAr : award.badgeNameEn}</strong>
                    <span className="muted">
                      {ar ? TIER_LABELS[award.tier].ar : TIER_LABELS[award.tier].en} ·{' '}
                      {ar ? LEVEL_LABELS[award.level].ar : LEVEL_LABELS[award.level].en}
                      {award.expiresAt
                        ? ` · ${ar ? 'حتى' : 'until'} ${dateText(award.expiresAt, ar)}`
                        : ''}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        {pending.length ? (
          <p className="subject-badges__pending">
            {ar
              ? `بانتظار الاعتماد: ${pending.map((award) => award.badgeNameAr).join('، ')}`
              : `Awaiting approval: ${pending.map((award) => award.badgeNameEn).join(', ')}`}
          </p>
        ) : null}
      </div>

      {next.length ? (
        <div className="badge-template badge-template--track">
          <header className="badge-template__head">
            <h4>{ar ? 'مسار الحصول على الشارات' : 'Path to next badges'}</h4>
            <span className="badge-template__count">
              {ar ? `${next.length} أقرب` : `${next.length} closest`}
            </span>
          </header>
          <ol className="badge-track-list">
            {next.map((item, index) => {
              const pct = Math.round(item.progress * 100);
              const metCount = item.criteria.filter((criterion) => criterion.met).length;
              return (
                <li key={item.badgeId} className="badge-track">
                  <header className="badge-track__head">
                    <span className="badge-track__index" aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <BadgeEmblem
                      tier={item.tier}
                      level={item.level}
                      icon={item.icon}
                      size={28}
                      muted
                    />
                    <div className="badge-track__title">
                      <strong>{ar ? item.nameAr : item.nameEn}</strong>
                      <span>
                        {metCount}/{item.criteria.length}{' '}
                        {ar ? 'شروط مكتملة' : 'criteria met'}
                      </span>
                    </div>
                    <em className="badge-track__pct">{pct}%</em>
                  </header>
                  <div
                    className="badge-track__bar"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                    aria-label={ar ? item.nameAr : item.nameEn}
                  >
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <table className="badge-track__table">
                    <thead>
                      <tr>
                        <th scope="col">{ar ? 'الحالة' : 'Status'}</th>
                        <th scope="col">{ar ? 'الشرط' : 'Criterion'}</th>
                        <th scope="col">{ar ? 'الحالي' : 'Current'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {item.criteria.map((criterion) => (
                        <tr
                          key={criterion.text}
                          className={criterion.met ? 'is-met' : 'is-open'}
                        >
                          <td>
                            <span className="badge-track__state">
                              {criterion.met ? (ar ? 'مكتمل' : 'Met') : ar ? 'متبقٍ' : 'Open'}
                            </span>
                          </td>
                          <td>{criterion.text}</td>
                          <td>{criterion.actual}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {item.qualifiedSince ? (
                    <p className="badge-track__note">
                      {ar
                        ? `الشروط متحققة منذ ${dateText(item.qualifiedSince, ar)} — تُمنح بعد ${item.sustainDays} يوماً متصلة.`
                        : `Qualifying since ${dateText(item.qualifiedSince, ar)} — awarded after ${item.sustainDays} days.`}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}

      <div className="subject-badges__coach">
        {tips ? (
          <ul className="subject-badges__tips">
            {tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        ) : null}
        <button
          type="button"
          className="button button--ghost button--small"
          disabled={coaching}
          onClick={() => void coach()}
        >
          {coaching
            ? ar
              ? 'يحلّل الذكاء الاصطناعي…'
              : 'Analysing…'
            : ar
              ? '+ نصائح الذكاء الاصطناعي لرفع المستوى'
              : '+ AI tips to level up'}
        </button>
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    </div>
  );
}

/** The badges section on a contact's page: as owner, tenant and (for linked vendors) worker. */
export function PartyBadgesPanel({
  partyId,
  locale,
  portal,
  initialSubjects = null,
}: {
  partyId: string;
  locale: Locale;
  portal: string;
  /** SSR payload — avoids a late client fetch pop-in on refresh. */
  initialSubjects?: SubjectBadges[] | null;
}) {
  const ar = locale === 'ar';
  const [subjects, setSubjects] = useState<SubjectBadges[] | null>(initialSubjects);

  useEffect(() => {
    setSubjects(initialSubjects);
  }, [initialSubjects]);

  const load = useCallback(async () => {
    try {
      const result = await getJson<{ subjects: SubjectBadges[] }>(
        `/api/portal/badges/party/${partyId}?locale=${locale}`,
      );
      setSubjects(result.subjects);
    } catch {
      setSubjects((current) => current ?? []);
    }
  }, [locale, partyId]);

  // Only client-fetch when the page did not already SSR the badges.
  useEffect(() => {
    if (initialSubjects != null) return;
    void load();
  }, [initialSubjects, load]);

  if (!subjects || subjects.length === 0) return null;
  return (
    <details className="contact-fold contact-section subject-badges-panel" open>
      <summary className="contact-fold__summary subject-badges-panel__head">
        <h2>{ar ? 'الشارات والتميّز' : 'Badges & excellence'}</h2>
      </summary>
      <div className="contact-fold__body">
        {subjects.map((subject) => (
          <SubjectBadgesView
            key={`${subject.subjectType}:${subject.subjectId}`}
            data={subject}
            locale={locale}
            portal={portal}
            showSubject={subjects.length > 1}
          />
        ))}
      </div>
    </details>
  );
}

/** The badges section on a property's page. */
export function PropertyBadgesPanel({
  propertyId,
  locale,
  portal,
}: {
  propertyId: string;
  locale: Locale;
  portal: string;
}) {
  const ar = locale === 'ar';
  const [data, setData] = useState<SubjectBadges | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getJson<{ badges: SubjectBadges | null }>(
      `/api/portal/badges/subject?type=property&id=${propertyId}&locale=${locale}`,
    )
      .then((result) => {
        if (!cancelled) setData(result.badges);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [locale, propertyId]);

  if (!data) return null;
  return (
    <details className="contact-fold subject-badges-panel" open>
      <summary className="contact-fold__summary subject-badges-panel__head">
        <h2>{ar ? 'شارات العقار' : 'Property badges'}</h2>
      </summary>
      <div className="contact-fold__body">
        <SubjectBadgesView data={data} locale={locale} portal={portal} />
      </div>
    </details>
  );
}
