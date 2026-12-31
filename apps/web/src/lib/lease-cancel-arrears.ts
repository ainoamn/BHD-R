import { formatMoney } from '@/lib/format';
import { periodLabel } from '@/lib/property-utilities-shared';
import {
  debtChipLabel,
  type DebtWarningItem,
  type DebtWarningLine,
} from '@/lib/tenant-debt-warning';
import type { MaintenanceWithArrears } from '@/lib/tenant-policy-shared';

function monthOf(line: DebtWarningLine, ar: boolean): string | null {
  if (line.periodYear && line.periodMonth) return periodLabel(line.periodYear, line.periodMonth, ar);
  const day = line.dueOn?.slice(0, 10);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return periodLabel(Number(day.slice(0, 4)), Number(day.slice(5, 7)), ar);
}

function itemMonths(item: DebtWarningItem, ar: boolean): string {
  const months = [
    ...new Set((item.lines ?? []).map((line) => monthOf(line, ar)).filter(Boolean) as string[]),
  ];
  if (!months.length) return '';
  if (months.length === 1) return months[0]!;
  return ar ? `من ${months[0]} إلى ${months[months.length - 1]}` : `from ${months[0]} to ${months[months.length - 1]}`;
}

function itemName(item: DebtWarningItem, ar: boolean): string {
  const service = item.lines?.find((line) => line.serviceCode)?.serviceCode;
  if (service === 'internet') return ar ? 'الإنترنت' : 'internet';
  if (service === 'phone') return ar ? 'الهاتف' : 'phone';
  if (service === 'gas') return ar ? 'الغاز' : 'gas';
  return debtChipLabel(item.category, ar);
}

export function leaseTermEnded(
  endsOn: string | null | undefined,
  status: string | null | undefined,
  today: string,
): boolean {
  if (status === 'ended' || status === 'terminated') return true;
  return Boolean(endsOn && endsOn < today);
}

/** Overdue amounts that must be named in the lease-cancellation notice. */
export function overdueCancelArrears(items: DebtWarningItem[]): DebtWarningItem[] {
  const overdue = items.filter((item) => item.overdue && BigInt(item.amountMinor || '0') > 0n);
  const split: DebtWarningItem[] = [];
  for (const item of overdue) {
    if (item.category !== 'service' || !item.lines?.length) {
      split.push(item);
      continue;
    }
    const groups = new Map<string, DebtWarningItem>();
    for (const line of item.lines.filter((entry) => entry.overdue)) {
      const key = line.serviceCode || 'service';
      const current = groups.get(key);
      if (current) {
        current.amountMinor = (BigInt(current.amountMinor) + BigInt(line.amountMinor)).toString();
        current.lines = [...(current.lines ?? []), line];
      } else {
        groups.set(key, {
          category: 'service',
          amountMinor: line.amountMinor,
          currency: line.currency || item.currency,
          overdue: true,
          lines: [line],
        });
      }
    }
    split.push(...(groups.size ? groups.values() : [item]));
  }
  return split;
}

export function leaseCancelArrearsNotice(
  items: DebtWarningItem[],
  locale: 'ar' | 'en',
  rule: MaintenanceWithArrears,
  today: string,
): { title: string; paragraphs: string[] } {
  const ar = locale === 'ar';
  const overdue = overdueCancelArrears(items);
  const lines = overdue.map((item) => {
    const amount = formatMoney(item.amountMinor, item.currency || 'OMR', locale);
    const months = itemMonths(item, ar);
    const name = itemName(item, ar);
    if (ar) {
      return months
        ? `متأخرات ${name} وقيمتها ${amount} وذلك عن ${months}`
        : `متأخرات ${name} وقيمتها ${amount}`;
    }
    return months
      ? `${name} arrears of ${amount} for ${months}`
      : `${name} arrears of ${amount}`;
  });
  const listed = lines.join(ar ? '، و' : '; ');
  if (ar) {
    return {
      title: 'إشعار قانوني بشأن طلب إلغاء عقد الإيجار',
      paragraphs: [
        `عزيزي المستأجر، نحيطكم علماً بأنه حتى تاريخ هذا الخطاب (${today}) توجد عليكم ${listed || 'متأخرات مستحقة'}.`,
        rule === 'block'
          ? 'ولا يجوز لكم تقديم طلب إلغاء عقد الإيجار إلا بعد تصفية كافة المتأخرات المستحقة عليكم حتى تاريخ هذا الخطاب، ولا يمكن الاستمرار في الطلب حتى يتم دفع هذه المبالغ كاملة.'
          : 'ونود إشعاركم بأن المالك لن يوافق على طلب الإلغاء حتى تتم تصفية المتأخرات كاملة. ويُعد هذا تنبيهاً لكم، ولا يترتب على استمراركم في تقديم الطلب أي التزام على المالك بقبول الطلب أو الموافقة عليه.',
      ],
    };
  }
  return {
    title: 'Legal notice on the lease cancellation request',
    paragraphs: [
      `Dear tenant, as of this notice (${today}) you owe ${listed || 'outstanding arrears'}.`,
      rule === 'block'
        ? 'You may not submit a lease cancellation request until every amount due as of this notice is settled, and the request cannot continue until those amounts are paid in full.'
        : 'The landlord will not approve the cancellation until the arrears are settled in full. This is a notice to you, and continuing with the request creates no obligation on the landlord to accept it.',
    ],
  };
}
