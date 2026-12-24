'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from '@/i18n/navigation';
import { browserNextMutation } from '@/lib/api';
import { BilingualFields } from '@/components/marketplace/bilingual-fields';

function localInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function WorkspaceAuctionCreateForm({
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
  const [title, setTitle] = useState({ ar: '', en: '' });
  const [location, setLocation] = useState({ ar: '', en: '' });
  const [description, setDescription] = useState({ ar: '', en: '' });
  const [facts, setFacts] = useState('');
  const start = new Date(Date.now() + 60 * 60 * 1000);
  const end = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const result = await browserNextMutation<{ auction: { id: string } }>(
        '/api/owner/marketplace/auctions',
        {
          method: 'POST',
          body: JSON.stringify({
            titleAr: title.ar,
            titleEn: title.en,
            descriptionAr: description.ar,
            descriptionEn: description.en,
            locationAr: location.ar,
            locationEn: location.en,
            startingPrice: Number(data.get('startingPrice')),
            area: Number(data.get('area') ?? 0),
            bedrooms: Number(data.get('bedrooms') ?? 0),
            bathrooms: Number(data.get('bathrooms') ?? 0),
            startsAt: new Date(String(data.get('startsAt') ?? '')).toISOString(),
            endsAt: new Date(String(data.get('endsAt') ?? '')).toISOString(),
            featured: data.get('featured') === 'on',
          }),
        },
      );
      router.push(`/${portal}/auctions/${result.auction.id}`);
      router.refresh();
    } catch {
      setError(
        ar
          ? 'تعذر إنشاء المزاد. راجع العنوان والسعر وجدول البداية والنهاية ثم أعد المحاولة.'
          : 'Could not create the auction. Check the title, price and schedule, then try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pmh-card marketplace-desk__form" onSubmit={onSubmit}>
      <header className="pmh-card__head">
        <h2>{ar ? 'بيانات المزاد' : 'Auction details'}</h2>
      </header>
      <p className="marketplace-desk__hint">
        {ar
          ? 'المالك ينشر المزاد، والمستخدم يزايد عليه من الصفحة العامة. الصياغة والترجمة الفورية تجهّزان النسختين العربية والإنجليزية.'
          : 'The owner publishes the auction and users bid on the public page. AI drafting and instant translation prepare both languages.'}
      </p>
      <BilingualFields
        locale={locale}
        kind="auction"
        title={title}
        location={location}
        description={description}
        facts={facts}
        onTitle={setTitle}
        onLocation={setLocation}
        onDescription={setDescription}
        titleLabelAr={ar ? 'عنوان المزاد' : 'Arabic title'}
        titleLabelEn={ar ? 'العنوان بالإنجليزية' : 'English title'}
        locationLabelAr={ar ? 'الموقع بالعربية' : 'Arabic location'}
        locationLabelEn={ar ? 'الموقع بالإنجليزية' : 'English location'}
      />
      <div className="marketplace-desk__form-grid">
        <label>
          {ar ? 'السعر الابتدائي (ر.ع)' : 'Starting price (OMR)'}
          <input
            name="startingPrice"
            type="number"
            min={1}
            required
            onChange={(event) =>
              setFacts(
                `${title.ar || title.en} ${location.ar || location.en} ${event.target.value} ر.ع`.trim(),
              )
            }
          />
        </label>
        <label>
          {ar ? 'يبدأ في' : 'Starts at'}
          <input name="startsAt" type="datetime-local" defaultValue={localInputValue(start)} required />
        </label>
        <label>
          {ar ? 'ينتهي في' : 'Ends at'}
          <input name="endsAt" type="datetime-local" defaultValue={localInputValue(end)} required />
        </label>
        <label>
          {ar ? 'المساحة م²' : 'Area m²'}
          <input
            name="area"
            type="number"
            min={0}
            defaultValue={0}
            onChange={(event) =>
              setFacts(
                `${location.ar || location.en} ${event.target.value} م² ${title.ar || title.en}`.trim(),
              )
            }
          />
        </label>
        <label>
          {ar ? 'الغرف' : 'Bedrooms'}
          <input name="bedrooms" type="number" min={0} defaultValue={0} />
        </label>
        <label>
          {ar ? 'الحمامات' : 'Bathrooms'}
          <input name="bathrooms" type="number" min={0} defaultValue={0} />
        </label>
        <label className="marketplace-desk__check">
          <input name="featured" type="checkbox" /> {ar ? 'إظهاره كمزاد مميز' : 'Mark as featured'}
        </label>
      </div>
      {error ? <p className="marketplace-desk__error">{error}</p> : null}
      <div className="marketplace-desk__actions">
        <button className="button button--primary" type="submit" disabled={busy}>
          {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ar ? 'نشر المزاد للعموم' : 'Publish auction'}
        </button>
      </div>
    </form>
  );
}

export function WorkspaceAuctionCloseButton({
  locale,
  auctionId,
}: {
  locale: 'ar' | 'en';
  auctionId: string;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="marketplace-desk__actions">
      <button
        type="button"
        className="button button--secondary"
        disabled={busy}
        onClick={() => {
          void (async () => {
            if (!window.confirm(ar ? 'إغلاق هذا المزاد الآن؟' : 'Close this auction now?')) return;
            setBusy(true);
            setError(null);
            try {
              await browserNextMutation(`/api/owner/marketplace/auctions/${auctionId}`, {
                method: 'PATCH',
                body: JSON.stringify({ close: true }),
              });
              router.refresh();
            } catch {
              setError(ar ? 'تعذر إغلاق المزاد.' : 'Could not close the auction.');
            } finally {
              setBusy(false);
            }
          })();
        }}
      >
        {busy ? (ar ? 'جارٍ الإغلاق…' : 'Closing…') : ar ? 'إغلاق المزاد' : 'Close auction'}
      </button>
      {error ? <p className="marketplace-desk__error">{error}</p> : null}
    </div>
  );
}
