'use client';

import { RoutedRequestsBoard } from '@/components/routed-requests-board';

/** Approved maintenance requests transferred to the maintenance team. */
export function TenantMaintenanceBoard({
  locale,
  active,
}: {
  locale: 'ar' | 'en';
  active: boolean;
}) {
  return <RoutedRequestsBoard locale={locale} active={active} department="maintenance" />;
}
