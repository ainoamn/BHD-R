'use client';

/** Download Excel or PDF with this tab's account, not whichever account owns the shared cookie. */
export async function downloadUtilityExport(
  query: string,
  format: 'xlsx' | 'pdf',
  locale: 'ar' | 'en',
): Promise<void> {
  const { claimProductSessionForActiveAu } = await import('@/lib/identity/client');
  const { readActiveAu, tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
  await claimProductSessionForActiveAu();
  const params = new URLSearchParams(query);
  const au = readActiveAu();
  if (au) params.set('au', au);
  params.set('export', format);
  params.set('lang', locale);
  const response = await fetch(`/api/owner/property-utilities?${params.toString()}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: tabBoundAuthHeaders({
      accept: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error('download_failed');
  const blob = await response.blob();
  const stamp = new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `property-utilities-${stamp}.${format}`;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

export function utilityTabQuery(query: string): string {
  const params = new URLSearchParams(query);
  try {
    const au = new URL(window.location.href).searchParams.get('au')?.trim() || '';
    if (au) params.set('au', au);
  } catch {
    /* keep the filtered query */
  }
  return params.toString();
}
