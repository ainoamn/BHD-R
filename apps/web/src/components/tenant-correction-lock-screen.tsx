import { Link } from '@/i18n/navigation';
import type { TenantCorrectionLock } from '@/lib/tenant-correction-lock';

export function TenantCorrectionLockScreen({
  locale,
  lock,
}: {
  locale: string;
  lock: TenantCorrectionLock;
}) {
  const ar = locale === 'ar';
  return (
    <section className="tenant-correction-lock" dir={ar ? 'rtl' : 'ltr'}>
      <p className="tenant-correction-lock__kicker">{ar ? 'تنبيه إيقاف الخدمات' : 'Services paused'}</p>
      <h1>
        {ar
          ? 'تم إيقاف الخدمات في الموقع حتى إكمال المستندات الناقصة'
          : 'Site services are stopped until the missing documents are completed'}
      </h1>
      <p>
        {ar
          ? 'رفضت الإدارة مستنداً أو أعادته. الطلبات والفواتير والمدفوعات والحجوزات والاطلاع عليها متوقفة الآن، ويبقى متاحاً فقط رفع المستندات الناقصة.'
          : 'Management rejected or returned a document. Requests, invoices, payments, bookings, and viewing them are paused. Only uploading the missing documents remains available.'}
      </p>
      <ul>
        {lock.items.map((item) => (
          <li key={`${item.kind}:${item.id}`}>
            <div>
              <strong>{item.reference}</strong>
              <span>
                {item.kind === 'renewal'
                  ? ar
                    ? 'مستند تجديد بانتظار التصحيح'
                    : 'Renewal document waiting for correction'
                  : ar
                    ? 'مستند حجز بانتظار التصحيح'
                    : 'Booking document waiting for correction'}
              </span>
            </div>
            <Link className="button button--primary" href={item.href}>
              {ar ? 'فتح التصحيح' : 'Open correction'}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
