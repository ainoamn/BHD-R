'use client';

import { useRef, useState } from 'react';
import { compressPhoto } from '@/components/stays/stay-handover-form';
import { HANDOVER_PHOTO_MAX } from '@/lib/stay-handover';
import { leaseCancelIdentityLabels } from '@/lib/lease-cancel-undertaking';

export type IdentityPhoto = { data: string; takenAt: string; source: 'camera' | 'device' };

export function LeaseCancelIdentity({
  locale,
  photos,
  onPhotos,
  onReading,
}: {
  locale: 'ar' | 'en';
  photos: Array<IdentityPhoto | null>;
  onPhotos: (photos: Array<IdentityPhoto | null>) => void;
  onReading: (reading: boolean) => void;
}) {
  const ar = locale === 'ar';
  const labels = leaseCancelIdentityLabels(ar);
  const hints = ar
    ? [
        'صوّر وجه البطاقة الشخصية بوضوح.',
        'صوّر ظهر البطاقة الشخصية بوضوح.',
        'التقط صورة شخصية واضحة لوجهك.',
      ]
    : [
        'Photograph the front of your ID clearly.',
        'Photograph the back of your ID clearly.',
        'Take a clear selfie of your face.',
      ];
  const inputs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const [error, setError] = useState<string | null>(null);

  async function take(index: number, file: File | undefined, source: IdentityPhoto['source']) {
    if (!file) return;
    setError(null);
    onReading(true);
    try {
      const data = await compressPhoto(file, HANDOVER_PHOTO_MAX);
      const next = [...photos];
      next[index] = { data, takenAt: new Date().toISOString(), source };
      onPhotos(next);
    } catch {
      setError(ar ? 'تعذّرت قراءة الصورة. أعد التصوير.' : 'The photo could not be read. Take it again.');
    } finally {
      onReading(false);
    }
  }

  return (
    <div className="lease-cancel-identity">
      <p className="tenant-wizard__intro">
        {ar
          ? 'بعد التوقيع الإلكتروني، صوّر بطاقتك من الأمام والخلف ثم التقط صورة شخصية. لن يُرسل الطلب إلى المالك قبل اكتمال هذه الصور.'
          : 'After the electronic signature, photograph the front and back of your ID, then take a selfie. The request is not sent to the landlord until these photos are complete.'}
      </p>
      <div className="lease-cancel-identity__grid">
        {labels.map((label, index) => (
          <section key={label} className="lease-cancel-identity__card">
            <strong>{label}</strong>
            <small>{hints[index]}</small>
            {photos[index] ? (
              <img src={photos[index]!.data} alt={label} />
            ) : (
              <div className="lease-cancel-identity__empty">{ar ? 'لم تُلتقط بعد' : 'Not captured yet'}</div>
            )}
            <input
              ref={inputs[index]}
              type="file"
              accept="image/*"
              capture={index === 2 ? 'user' : 'environment'}
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void take(index, file, 'camera');
              }}
            />
            <button
              type="button"
              className="button button--secondary button--tiny"
              onClick={() => inputs[index]?.current?.click()}
            >
              {photos[index] ? (ar ? 'إعادة التصوير' : 'Retake') : ar ? 'تصوير' : 'Capture'}
            </button>
          </section>
        ))}
      </div>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function identityPhotosReady(photos: Array<IdentityPhoto | null>): photos is IdentityPhoto[] {
  return photos.length === 3 && photos.every((photo) => Boolean(photo?.data.startsWith('data:image/')));
}
