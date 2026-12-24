'use client';

import { useMemo, useState } from 'react';
import { Link } from '@/i18n/navigation';
import {
  MARKETPLACE_CATALOGUE,
  MARKETPLACE_CITY_LABELS,
  citiesForKind,
  listMarketplace,
  type MarketplaceCity,
  type MarketplaceEntry,
  type MarketplaceKind,
} from '@/lib/marketplace-directory';

function initial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?';
}

function EntryCard({
  entry,
  ar,
  requestHref,
}: {
  entry: MarketplaceEntry;
  ar: boolean;
  requestHref?: string;
}) {
  const city = MARKETPLACE_CITY_LABELS[entry.city];
  const tags = ar ? entry.specialtiesAr : entry.specialtiesEn;
  const phoneHref = entry.phone ? `tel:${entry.phone.replace(/\s+/g, '')}` : null;
  const mailHref =
    entry.email && !entry.email.endsWith('@example.bhd-om.local')
      ? `mailto:${entry.email}`
      : null;

  return (
    <article className="mkt-card">
      <div className="mkt-card__top">
        <span className="mkt-card__mark" aria-hidden="true">
          {initial(ar ? entry.nameAr : entry.nameEn)}
        </span>
        <div className="mkt-card__badges">
          {entry.featured ? (
            <span className="mkt-pill mkt-pill--featured">{ar ? 'مميّز' : 'Featured'}</span>
          ) : null}
          {entry.verified ? (
            <span className="mkt-pill mkt-pill--verified">{ar ? 'موثّق' : 'Verified'}</span>
          ) : null}
        </div>
      </div>
      <div>
        <h2>{ar ? entry.nameAr : entry.nameEn}</h2>
        <p className="mkt-card__city">{ar ? city.ar : city.en}</p>
      </div>
      <p className="mkt-card__tagline">{ar ? entry.taglineAr : entry.taglineEn}</p>
      {tags.length ? (
        <ul className="mkt-card__tags">
          {tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      ) : null}
      <div className="mkt-card__actions">
        {requestHref ? (
          <Link className="mkt-card__primary" href={requestHref}>
            {ar ? 'اطلب الخدمة' : 'Request'}
          </Link>
        ) : null}
        {phoneHref ? (
          <a className={requestHref ? undefined : 'mkt-card__primary'} href={phoneHref}>
            {ar ? 'اتصل' : 'Call'}
          </a>
        ) : null}
        {mailHref ? <a href={mailHref}>{ar ? 'بريد' : 'Email'}</a> : null}
        {entry.website ? (
          <a href={entry.website} target="_blank" rel="noopener noreferrer">
            {ar ? 'الموقع' : 'Website'}
          </a>
        ) : null}
      </div>
    </article>
  );
}

export function DirectoryBrowse({
  kind,
  locale,
  joinHref,
  catalogue = MARKETPLACE_CATALOGUE,
  request = true,
}: {
  kind: MarketplaceKind;
  locale: string;
  joinHref?: string;
  catalogue?: MarketplaceEntry[];
  request?: boolean;
}) {
  const ar = locale !== 'en';
  const [q, setQ] = useState('');
  const [city, setCity] = useState<MarketplaceCity | 'all'>('all');
  const cities = useMemo(() => citiesForKind(kind, catalogue), [kind, catalogue]);
  const rows = useMemo(() => listMarketplace(kind, { q, city }, catalogue), [kind, q, city, catalogue]);

  return (
    <div>
      <div className="mkt-filters">
        <label>
          {ar ? 'بحث' : 'Search'}
          <input
            type="search"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={ar ? 'اسم المكتب أو التخصص…' : 'Name or specialty…'}
            autoComplete="off"
          />
        </label>
        <label>
          {ar ? 'المدينة' : 'City'}
          <select
            value={city}
            onChange={(event) => setCity(event.target.value as MarketplaceCity | 'all')}
          >
            <option value="all">{ar ? 'كل المدن' : 'All cities'}</option>
            {cities.map((id) => (
              <option key={id} value={id}>
                {ar ? MARKETPLACE_CITY_LABELS[id].ar : MARKETPLACE_CITY_LABELS[id].en}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="mkt-count">
        {ar ? `${rows.length} نتيجة` : `${rows.length} result${rows.length === 1 ? '' : 's'}`}
      </p>

      {rows.length ? (
        <div className="mkt-grid">
          {rows.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              ar={ar}
              {...(request ? { requestHref: `/services/request?kind=${entry.kind}&entry=${entry.id}` } : {})}
            />
          ))}
        </div>
      ) : (
        <div className="mkt-empty">
          <strong>{ar ? 'لا توجد نتائج' : 'No matches'}</strong>
          <p>
            {ar
              ? 'جرّب مدينة أخرى أو امسح البحث. يمكن للمقدّم أيضاً نشر خدمته في الدليل.'
              : 'Try another city or clear the search. Providers can also publish a service in the directory.'}
          </p>
          {joinHref ? (
            <p style={{ marginTop: '0.75rem' }}>
              <a className="button button--gold button--small" href={joinHref}>
                {ar ? 'انشر خدمتك' : 'Publish your service'}
              </a>
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
