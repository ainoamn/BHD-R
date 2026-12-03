import 'server-only';
import type { TermsWorkspacePayload } from '@/components/booking-terms-workspace-view';
import { loadOwnerApprovalPolicyBundle } from '@/lib/approval-policy-neon';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { loadBookingTermsOverview } from '@/lib/booking-terms-neon';
import { loadOwnerLeaseDocumentRules } from '@/lib/lease-document-rules-neon';
import type { Viewer } from '@/lib/types';

/** SSR payload for owner/developer terms soft pane (hard refresh paints with the page). */
export async function loadOwnerTermsWorkspace(
  viewer: Viewer,
): Promise<TermsWorkspacePayload | null> {
  if (!viewer.organizationId || !hasDatabaseUrl()) return null;
  const scope = {
    organizationId: viewer.organizationId,
    userId: viewer.id,
    partyId: viewer.partyId ?? null,
    roles: viewer.roles,
  };
  let overview: Awaited<ReturnType<typeof loadBookingTermsOverview>> | null = null;
  try {
    overview = await loadBookingTermsOverview(scope);
  } catch (error) {
    console.error('[terms] overview SSR failed', error);
    return null;
  }
  const [approval, documentRules] = await Promise.all([
    loadOwnerApprovalPolicyBundle(scope, null).catch(() => null),
    loadOwnerLeaseDocumentRules(scope, null).catch(() => null),
  ]);
  return {
    overview,
    approval: approval
      ? {
          rentPrerequisites: approval.rentPrerequisites,
          kinds: approval.kinds.map((row) => ({
            kind: row.kind,
            initialPolicy: row.own?.policy ?? null,
            delegateName: row.own?.delegate?.name ?? null,
            inherited: row.inherited,
          })),
        }
      : null,
    documentRules: documentRules?.own?.rules ?? null,
  };
}
