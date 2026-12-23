import { TenantCorrectionLockScreen } from '@/components/tenant-correction-lock-screen';
import { bookingCorrectionAllowed } from '@/lib/tenant-correction-lock';
import { loadTenantCorrectionLock } from '@/lib/tenant-correction-lock-neon';

/** Lock screen for a signed-in tenant, or null when the account is open. */
export async function tenantCorrectionScreen(locale: string, userId: string | null | undefined) {
  if (!userId) return null;
  const lock = await loadTenantCorrectionLock(userId).catch(() => null);
  if (!lock?.locked) return null;
  return TenantCorrectionLockScreen({ locale, lock });
}

/** Booking pages stay open only for the reservation whose documents were returned. */
export async function tenantBookingCorrectionScreen(
  locale: string,
  userId: string | null | undefined,
  reference: string,
) {
  if (!userId) return null;
  const lock = await loadTenantCorrectionLock(userId).catch(() => null);
  if (!lock?.locked || bookingCorrectionAllowed(lock, reference)) return null;
  return TenantCorrectionLockScreen({ locale, lock });
}
