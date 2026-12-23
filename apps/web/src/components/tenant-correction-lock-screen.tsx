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
      <p className="tenant-correction-lock__kicker">{ar ? 'الحساب متوقف مؤقتاً' : 'Account paused'}</p>
      <h1>{ar ? 'صحّح المستندات المطلوبة أولاً' : 'Correct the required documents first'}</h1>
      <p>
        {ar
          ? 'أعادت الإدارة مستنداً أو رفضته. حتى تعيد رفع التصحيح تتوقف كل إجراءات الحساب، بما فيها الطلبات والفواتير والمدفوعات والحجوزات والاطلاع عليها.'
          : 'Management returned or rejected a document. Until you upload the correction, every account action stays closed, including requests, invoices, payments, bookings, and viewing them.'}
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
