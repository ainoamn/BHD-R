import { formatMoney } from '@/lib/format';
import { periodLabel, type UtilityBoard } from '@/lib/property-utilities-shared';
import '@/app/property-utilities.css';

export function PropertyUtilitiesPrint({ board, locale }: { board: UtilityBoard; locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const money = (amount: string) => formatMoney(amount, board.summary.currency, locale);
  return (
    <article className="pu pu-print">
      <h1>{ar ? 'تقرير فواتير خدمات العقارات' : 'Property service bill report'}</h1>
      <p className="pu-lead">
        {board.contract
          ? `${ar ? 'العقد' : 'Contract'} ${board.contract.reference} · ${board.contract.startsOn} → ${board.contract.endsOn}`
          : ar
            ? 'حسابات الخدمة والمتأخرات والمدفوعات'
            : 'Service accounts, arrears and payments'}
      </p>
      <p>
        {ar ? 'المتأخرات' : 'Arrears'}: {money(board.summary.arrearsMinor)} · {ar ? 'المدفوع' : 'Paid'}:{' '}
        {money(board.summary.paidMinor)}
      </p>
      <table className="pu-table">
        <thead>
          <tr>
            <th>{ar ? 'المبنى' : 'Building'}</th>
            <th>{ar ? 'الوحدة' : 'Unit'}</th>
            <th>{ar ? 'الخدمة' : 'Service'}</th>
            <th>{ar ? 'الحساب' : 'Account'}</th>
            <th>{ar ? 'الشهر' : 'Month'}</th>
            <th>{ar ? 'المبلغ' : 'Amount'}</th>
            <th>{ar ? 'المدفوع' : 'Paid'}</th>
            <th>{ar ? 'المتأخر' : 'Arrears'}</th>
          </tr>
        </thead>
        <tbody>
          {board.bills.map((bill) => (
            <tr key={bill.id}>
              <td>{bill.buildingNumber}</td>
              <td>{bill.unitCode || '—'}</td>
              <td>{ar ? bill.serviceAr : bill.serviceEn}</td>
              <td>{bill.accountNumber || '—'}</td>
              <td>{periodLabel(bill.periodYear, bill.periodMonth, ar)}</td>
              <td>{money(bill.amountMinor)}</td>
              <td>{money(bill.paidMinor)}</td>
              <td>{money(bill.arrearsMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
