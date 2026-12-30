import 'server-only';
import { sql } from 'drizzle-orm';
import { appLink, notifyInTx } from '@/lib/email-notify';
import { rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import {
  REQUEST_DEPARTMENTS,
  departmentHref,
  requestDepartment,
} from '@/lib/request-routing-shared';
import { isTenantRequestType, tenantRequestTypeLabel } from '@/lib/tenant-requests-shared';

export async function notifyRequestDepartment(
  tx: ElevatedTx,
  input: {
    orgId: string;
    requestId: string;
    reference: string;
    type: string;
    awaitingPayment?: boolean;
    awaitingAssessment?: boolean;
    afterPayment?: boolean;
  },
): Promise<void> {
  const department = requestDepartment(input.type);
  const target = REQUEST_DEPARTMENTS[department];
  try {
    const users = await tx.transaction(async (savepoint) => {
      const members = rowsOf<{
        user_id: string;
        role_key: string;
        permissions: unknown;
      }>(
        await savepoint.execute(sql`
          select m.user_id::text, m.role_key,
                 coalesce(r.permissions, m.permissions) as permissions
          from memberships m
          join users u on u.id = m.user_id and u.disabled_at is null
          left join organization_roles r
            on r.organization_id = m.organization_id
           and m.role_key = 'custom:' || r.id::text
           and r.status = 'active'
          where m.organization_id = ${input.orgId}::uuid and m.status = 'active'
        `),
      );
      const selected = members.filter((member) => {
        if (target.roles.includes(member.role_key)) return true;
        const permissions = Array.isArray(member.permissions) ? member.permissions : [];
        const custom =
          member.role_key === 'custom_member' || member.role_key.startsWith('custom:');
        if (!custom) return false;
        if (department === 'accounting')
          return permissions.includes('accounting.manage') || permissions.includes('cheque.manage');
        if (department === 'maintenance') return permissions.includes('maintenance.update');
        return false;
      });
      const recipients = selected.length
        ? selected
        : members.filter((member) =>
            ['organization_owner', 'organization_admin'].includes(member.role_key),
          );
      return [...new Set(recipients.map((member) => member.user_id))].slice(0, 15);
    });
    if (!users.length) return;
    const label = isTenantRequestType(input.type) ? tenantRequestTypeLabel(input.type, true) : 'طلب';
    await notifyInTx(tx, {
      orgId: input.orgId,
      aggregateType: 'tenant_request',
      aggregateId: input.requestId,
      audience: { users },
      dedupeKey: `request-routed:${input.requestId}:${input.afterPayment ? 'paid' : 'approved'}`,
      content: () => ({
        templateId: 'request-department-routing',
        tone: department === 'maintenance' ? 'maintenance' : 'request',
        subject: `طلب محال إلى ${target.ar} — ${input.reference}`,
        title: `طلب محال إلى ${target.ar}`,
        lines: [
          input.afterPayment
            ? `تم سداد تكلفة الصيانة للطلب ${input.reference}، ويمكن لفريق الصيانة بدء التنفيذ.`
            : `تم اعتماد الطلب ${input.reference} وتحويله إلى ${target.ar} للمتابعة والتنفيذ.`,
          ...(input.awaitingAssessment
            ? ['الصيانة على حساب المستأجر: قيّم الضرر وحدّد التكلفة ثم اعتمدها ليصل الطلب للمستأجر.']
            : []),
          ...(input.awaitingPayment
            ? ['يبدأ تنفيذ الصيانة بعد سداد المستأجر للفاتورة.']
            : []),
        ],
        details: [
          { label: 'رقم الطلب', value: input.reference },
          { label: 'نوع الطلب', value: label },
          { label: 'الجهة المحال إليها', value: target.ar },
        ],
        cta: {
          label: 'فتح الطلب',
          url: appLink(`/ar${departmentHref(department, input.requestId)}`),
        },
      }),
    });
  } catch (error) {
    console.error(
      'request routing notification failed',
      input.requestId,
      error instanceof Error ? error.message : 'unknown',
    );
  }
}
