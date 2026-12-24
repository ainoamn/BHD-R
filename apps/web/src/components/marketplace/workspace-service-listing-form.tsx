'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from '@/i18n/navigation';
import { browserNextMutation } from '@/lib/api';
import { BilingualFields } from '@/components/marketplace/bilingual-fields';
import { MARKETPLACE_CITY_LABELS, type MarketplaceCity, type MarketplaceKind } from '@/lib/marketplace-directory';

const CITIES = Object.keys(MARKETPLACE_CITY_LABELS) as MarketplaceCity[];

export function WorkspaceServiceListingForm({
  locale,
  portal,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<MarketplaceKind>('office');
  const [name, setName] = useState({ ar: '', en: '' });
  const [cityLabel, setCityLabel] = useState({ ar: 'مسقط', en: 'Muscat' });
  const [tagline, setTagline] = useState({ ar: '', en: '' });
  const [specialtiesAr, setSpecialtiesAr] = useState('');
  const [specialtiesEn, setSpecialtiesEn] = useState('');
  const specialtyTimer = useRef<number>(0);

  useEffect(() => () => window.clearTimeout(specialtyTimer.current), []);

  function scheduleSpecialty(source: string, target: 'ar' | 'en') {
    window.clearTimeout(specialtyTimer.current);
    if (source.trim().length < 3) return;
    specialtyTimer.current = window.setTimeout(() => {
      void (async () => {
        try {
          const result = await browserNextMutation<{ text: string }>('/api/owner/marketplace/assist', {
            method: 'POST',
            body: JSON.stringify({ action: 'translate', text: source, target }),
          });
          if (target === 'en') setSpecialtiesEn(result.text);
          else setSpecialtiesAr(result.text);
        } catch {
          /* keep the typed value */
        }
      })();
    }, 700);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await browserNextMutation('/api/owner/marketplace/services', {
        method: 'POST',
        body: JSON.stringify({
          action: 'list',
          kind,
          nameAr: name.ar,
          nameEn: name.en,
          taglineAr: tagline.ar,
          taglineEn: tagline.en,
          city: String(data.get('city') ?? 'muscat'),
          specialtiesAr,
          specialtiesEn,
          phone: String(data.get('phone') ?? ''),
          email: String(data.get('email') ?? ''),
        }),
      });
      router.push(`/${portal}/services/mine`);
      router.refresh();
    } catch {
      setError(ar ? 'تعذر نشر الخدمة. راجع الاسم والمدينة.' : 'Could not publish the service.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pmh-card marketplace-desk__form" onSubmit={onSubmit}>
      <header className="pmh-card__head">
        <h2>{ar ? 'نشر خدمة' : 'Publish a service'}</h2>
      </header>
      <p className="marketplace-desk__hint">
        {ar
          ? 'المقدّم يعرض خدمته في الدليل العام، والمحتاج يطلبها من البطاقة.'
          : 'The provider lists the service in the public directory, and clients request it from the card.'}
      </p>
      <div className="marketplace-desk__form-grid">
        <label>
          {ar ? 'نوع الخدمة' : 'Service type'}
          <select value={kind} onChange={(event) => setKind(event.target.value as MarketplaceKind)}>
            <option value="office">{ar ? 'مكتب عقاري' : 'Real estate office'}</option>
            <option value="appraiser">{ar ? 'مثمّن' : 'Appraiser'}</option>
            <option value="insurer">{ar ? 'تأمين' : 'Insurance'}</option>
          </select>
        </label>
        <label>
          {ar ? 'المدينة' : 'City'}
          <select
            name="city"
            defaultValue="muscat"
            onChange={(event) => {
              const city = event.target.value as MarketplaceCity;
              setCityLabel({
                ar: MARKETPLACE_CITY_LABELS[city].ar,
                en: MARKETPLACE_CITY_LABELS[city].en,
              });
            }}
          >
            {CITIES.map((city) => (
              <option key={city} value={city}>
                {ar ? MARKETPLACE_CITY_LABELS[city].ar : MARKETPLACE_CITY_LABELS[city].en}
              </option>
            ))}
          </select>
        </label>
      </div>
      <BilingualFields
        locale={locale}
        kind="service"
        title={name}
        location={cityLabel}
        description={tagline}
        facts={`${name.ar || name.en} ${kind} ${cityLabel.ar} ${specialtiesAr}`}
        onTitle={setName}
        onLocation={setCityLabel}
        onDescription={setTagline}
        titleLabelAr={ar ? 'اسم الخدمة أو المكتب' : 'Arabic service name'}
        titleLabelEn={ar ? 'الاسم بالإنجليزية' : 'English service name'}
        locationLabelAr={ar ? 'المدينة بالعربية' : 'Arabic city'}
        locationLabelEn={ar ? 'المدينة بالإنجليزية' : 'English city'}
      />
      <div className="marketplace-desk__form-grid">
        <label>
          {ar ? 'التخصصات بالعربية' : 'Arabic specialties'}
          <input
            value={specialtiesAr}
            onChange={(event) => {
              const value = event.target.value;
              setSpecialtiesAr(value);
              if (!specialtiesEn.trim()) scheduleSpecialty(value, 'en');
            }}
            placeholder={ar ? 'بيع، إيجار، إدارة' : 'Sale, rent, management'}
          />
        </label>
        <label>
          {ar ? 'التخصصات بالإنجليزية' : 'English specialties'}
          <input
            value={specialtiesEn}
            onChange={(event) => {
              const value = event.target.value;
              setSpecialtiesEn(value);
              if (!specialtiesAr.trim()) scheduleSpecialty(value, 'ar');
            }}
          />
        </label>
        <label>
          {ar ? 'الهاتف' : 'Phone'}
          <input name="phone" />
        </label>
        <label>
          {ar ? 'البريد' : 'Email'}
          <input name="email" type="email" />
        </label>
      </div>
      {error ? <p className="marketplace-desk__error">{error}</p> : null}
      <div className="marketplace-desk__actions">
        <button className="button button--primary" type="submit" disabled={busy}>
          {busy ? (ar ? 'جارٍ النشر…' : 'Publishing…') : ar ? 'نشر الخدمة' : 'Publish service'}
        </button>
      </div>
    </form>
  );
}
