'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from '@/i18n/navigation';
import { browserNextMutation } from '@/lib/api';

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
            titleAr: String(data.get('titleAr') ?? ''),
            titleEn: String(data.get('titleEn') ?? ''),
            descriptionAr: String(data.get('descriptionAr') ?? ''),
            locationAr: String(data.get('locationAr') ?? ''),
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
      setError(ar ? 'تعذر إنشاء المزاد. راجع البيانات ثم أعد المحاولة.' : 'Could not create the auction.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="marketplace-workspace__panel marketplace-workspace__form" onSubmit={onSubmit}>
      <h2>{ar ? 'إنشاء مزاد' : 'Create auction'}</h2>
      <div className="marketplace-workspace__form-grid">
        <label>
          {ar ? 'عنوان المزاد' : 'Auction title'}
          <input name="titleAr" required minLength={3} />
        </label>
        <label>
          {ar ? 'العنوان بالإنجليزية' : 'English title'}
          <input name="titleEn" />
        </label>
        <label>
          {ar ? 'الموقع' : 'Location'}
          <input name="locationAr" required />
        </label>
        <label>
          {ar ? 'السعر الابتدائي (ر.ع)' : 'Starting price (OMR)'}
          <input name="startingPrice" type="number" min={1} required />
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
          <input name="area" type="number" min={0} defaultValue={0} />
        </label>
        <label>
          {ar ? 'الغرف' : 'Bedrooms'}
          <input name="bedrooms" type="number" min={0} defaultValue={0} />
        </label>
        <label>
          {ar ? 'الحمامات' : 'Bathrooms'}
          <input name="bathrooms" type="number" min={0} defaultValue={0} />
        </label>
        <label className="marketplace-workspace__wide">
          {ar ? 'الوصف' : 'Description'}
          <textarea name="descriptionAr" rows={4} />
        </label>
        <label>
          <input name="featured" type="checkbox" /> {ar ? 'مزاد مميز' : 'Featured auction'}
        </label>
      </div>
      {error ? <p className="marketplace-workspace__meta">{error}</p> : null}
      <button className="button button--primary" type="submit" disabled={busy}>
        {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ar ? 'نشر المزاد' : 'Publish auction'}
      </button>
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

  return (
    <button
      type="button"
      className="button button--secondary"
      disabled={busy}
      onClick={() => {
        void (async () => {
          setBusy(true);
          try {
            await browserNextMutation(`/api/owner/marketplace/auctions/${auctionId}`, {
              method: 'PATCH',
              body: JSON.stringify({ close: true }),
            });
            router.refresh();
          } finally {
            setBusy(false);
          }
        })();
      }}
    >
      {busy ? (ar ? 'جارٍ الإغلاق…' : 'Closing…') : ar ? 'إغلاق المزاد' : 'Close auction'}
    </button>
  );
}
