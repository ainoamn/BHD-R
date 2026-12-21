'use client';

import { ListReportButton } from '@/components/list-report-panel';
import { formatMoney } from '@/lib/format';
import type { PropertyStaySettingsUnit } from '@/lib/property-stay-settings';
import { stayStatusLabel } from '@/lib/ui-labels';
import type { OpsStayBooking } from '@/components/stays/stay-ops-bookings-table';

function publishLabel(status: string, ar: boolean): string {
  if (status === 'published') return ar ? 'منشور' : 'Published';
  if (status === 'unpublished') return ar ? 'غير منشور' : 'Unpublished';
  return ar ? 'مسودة' : 'Draft';
}

export function StaysDashboardReport({
  locale,
  units,
  upcoming,
}: {
  locale: string;
  units: PropertyStaySettingsUnit[];
  upcoming: OpsStayBooking[];
}) {
  const loc = locale === 'en' ? 'en' : 'ar';
  const ar = loc === 'ar';
  const unitRows = units.map((unit) => [
    ar ? 'وحدة' : 'Unit',
    (ar ? unit.unitNameAr || unit.unitNameEn : unit.unitNameEn || unit.unitNameAr) || unit.unitCode,
    [
      (ar ? unit.propertyNameAr || unit.propertyNameEn : unit.propertyNameEn || unit.propertyNameAr) || '—',
      unit.baseNightlyMinor ? formatMoney(unit.baseNightlyMinor, unit.currency, loc) : '',
    ]
      .filter(Boolean)
      .join(' · '),
    publishLabel(unit.publishStatus, ar),
  ]);
  const bookingRows = upcoming.map((booking) => [
    ar ? 'حجز' : 'Booking',
    booking.guestDisplayName || booking.referenceCode,
    [
      (ar ? booking.propertyNameAr || booking.propertyNameEn : booking.propertyNameEn || booking.propertyNameAr) || '—',
      `${booking.checkInOn} → ${booking.checkOutOn}`,
      formatMoney(booking.totalMinor, booking.currency, loc),
    ].join(' · '),
    stayStatusLabel(booking.status, loc),
  ]);
  return (
    <div className="stays-portal__report">
      <ListReportButton
        locale={loc}
        title={ar ? 'تقرير لوحة الإقامات' : 'Stays dashboard report'}
        subtitle={ar ? 'الوحدات والحجوزات القادمة' : 'Units and upcoming bookings'}
        columns={ar ? ['النوع', 'الاسم', 'التفاصيل', 'الحالة'] : ['Kind', 'Name', 'Details', 'Status']}
        rows={[...unitRows, ...bookingRows]}
      />
    </div>
  );
}
