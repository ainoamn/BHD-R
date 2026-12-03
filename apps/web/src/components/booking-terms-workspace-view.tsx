import { EmptyState } from '@bhd-r/ui';
import {
  ApprovalPolicyCard,
  type ApprovalPolicyKindState,
} from '@/components/approval-policy-card';
import { BookingTermsEditor } from '@/components/booking-terms-editor';
import { BookingTermsPropertyList } from '@/components/booking-terms-property-list';
import { LeaseDocumentRulesCard } from '@/components/lease-document-rules-card';
import { TermsLetterheadEditor } from '@/components/terms-letterhead-editor';
import type { RentAutoContractPrerequisites } from '@/lib/approval-policy';
import type { BookingTermsOverview } from '@/lib/booking-terms';
import {
  DEFAULT_LEASE_DOCUMENT_RULES,
  type LeaseDocumentRules,
} from '@/lib/lease-document-rules';

export type TermsWorkspacePayload = {
  overview: BookingTermsOverview;
  approval: {
    rentPrerequisites: RentAutoContractPrerequisites;
    kinds: ApprovalPolicyKindState[];
  } | null;
  documentRules: LeaseDocumentRules | null;
};

/** Presentational terms workspace — safe for SSR seed and soft-pane client host. */
export function BookingTermsWorkspaceView({
  locale,
  portal,
  payload,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  payload: TermsWorkspacePayload;
}) {
  const ar = locale === 'ar';
  const { overview, approval, documentRules } = payload;
  const rows = overview.properties;
  const templateSaved = overview.organizationTerms;

  return (
    <div className="ops-workspace ops-workspace--terms ops-workspace--exec">
      {approval ? (
        <ApprovalPolicyCard
          locale={locale}
          portal={portal}
          propertyId={null}
          rentPrerequisites={approval.rentPrerequisites}
          kinds={approval.kinds}
        />
      ) : null}
      {documentRules ? (
        <LeaseDocumentRulesCard
          locale={locale}
          propertyId={null}
          initialRules={documentRules}
          inherited={{ source: 'default', rules: DEFAULT_LEASE_DOCUMENT_RULES }}
        />
      ) : null}
      <BookingTermsEditor
        locale={locale}
        portal={portal}
        target={{ kind: 'organization' }}
        initialTerms={overview.organizationTerms}
        letterhead={overview.letterhead}
      />

      <TermsLetterheadEditor locale={locale} initial={overview.letterhead} />

      <div className="form-shell booking-terms-overview">
        <header className="property-manage-hub__header">
          <div>
            <h2>{ar ? 'شروط العقارات' : 'Property terms'}</h2>
            <p className="muted">
              {ar
                ? 'كل عقار يستورد الصيغة الموحدة أعلاه كما هي. اختر عقاراً لتخصيص شروطه إن احتاج شروطاً مختلفة.'
                : 'Every property inherits the standard terms above as-is. Pick a property to customize its terms.'}
            </p>
          </div>
        </header>

        {rows.length === 0 ? (
          <EmptyState
            title={ar ? 'لا توجد عقارات بعد' : 'No properties yet'}
            description={
              ar
                ? 'أضف عقاراً أولاً — سيستخدم الصيغة الموحدة تلقائياً.'
                : 'Add a property first — it will use the standard terms automatically.'
            }
          />
        ) : (
          <BookingTermsPropertyList
            locale={locale}
            portal={portal}
            rows={rows}
            templateSaved={{
              sale: Boolean(templateSaved.sale),
              rent: Boolean(templateSaved.rent),
              daily: Boolean(templateSaved.daily),
            }}
          />
        )}
      </div>
    </div>
  );
}
