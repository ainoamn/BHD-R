import 'server-only';
import { EmptyState } from '@bhd-r/ui';
import { BookingTermsWorkspaceView } from '@/components/booking-terms-workspace-view';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { loadOwnerTermsWorkspace } from '@/lib/owner-terms-workspace';
import { requirePortal } from '@/lib/viewer';

export async function BookingTermsOverview({
  locale,
  portal,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
}) {
  const viewer = await requirePortal(locale, portal);
  const ar = locale === 'ar';
  if (!viewer.organizationId || !hasDatabaseUrl()) {
    return <EmptyState title={ar ? 'لا توجد بيانات' : 'No data'} />;
  }
  const payload = await loadOwnerTermsWorkspace(viewer);
  if (!payload) {
    return (
      <div className="form-shell booking-terms-overview">
        <p className="notice notice--error" role="alert">
          {ar
            ? 'تعذّر تحميل الشروط والأحكام مؤقتاً — أعد تحميل الصفحة.'
            : 'Could not load terms right now — reload the page.'}
        </p>
      </div>
    );
  }
  return <BookingTermsWorkspaceView locale={locale} portal={portal} payload={payload} />;
}
