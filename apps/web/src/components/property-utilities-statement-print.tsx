import { formatMoney } from '@/lib/format';
import { PropertyUtilitiesPrintActions } from '@/components/property-utilities-print-actions';
import { periodLabel, type UtilityStatement } from '@/lib/property-utilities-shared';
import '@/app/property-utilities.css';

function stamp(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function PropertyUtilitiesStatementPrint({
  statement,
  locale,
  search,
  issuedAt,
  printedBy,
  verifyUrl,
  qrSvg,
}: {
  statement: UtilityStatement;
  locale: 'ar' | 'en';
  search: string;
  issuedAt: string;
  printedBy: string;
  verifyUrl: string;
  qrSvg: string;
}) {
  const ar = locale === 'ar';
  const money = (amount: string) => formatMoney(amount, statement.account.currency || 'OMR', locale);
  const service =
    statement.account.serviceCode === 'water_sewage'
      ? ar
        ? 'الماء'
        : 'Water'
      : ar
        ? statement.account.serviceAr
        : statement.account.serviceEn;
  let balance = 0n;

  return (
    <article className="pu pu-print">
      <PropertyUtilitiesPrintActions locale={locale} query={search} />
      <header className="pu-print-letterhead">
        <img src="/brand/bhd-official-symbol.svg" alt="BHD" width={118} height={38} />
        <div>
          <p className="pu-print-kicker">BHD R · {ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'}</p>
          <h1>{ar ? 'كشف حساب فواتير الخدمة' : 'Service bill account statement'}</h1>
          <p className="pu-lead">
            {ar ? statement.account.propertyNameAr : statement.account.propertyNameEn}
            {' · '}
            {statement.account.unitCode || (ar ? 'المبنى' : 'Building')}
            {' · '}
            {service}
            {' · '}
            <bdi dir="ltr">{statement.account.accountNumber || '—'}</bdi>
          </p>
          <p>
            {ar ? 'تاريخ ووقت الإصدار' : 'Issued'}: {stamp(issuedAt, ar)}
            {' · '}
            {ar ? 'طُبع بواسطة' : 'Printed by'}: {printedBy}
          </p>
        </div>
        <div className="pu-print-qr">
          <div dangerouslySetInnerHTML={{ __html: qrSvg }} />
          <span>{ar ? 'امسح للتحقق والتحميل' : 'Scan to verify and download'}</span>
        </div>
      </header>
      <p className="pu-muted">
        {ar ? 'رابط التحقق والتحميل' : 'Verification and download'}: <bdi dir="ltr">{verifyUrl}</bdi>
      </p>
      <p className="pu-print-summary">
        {ar ? 'إجمالي الفواتير' : 'Billed'}: {money(statement.billedMinor)}
        {' · '}
        {ar ? 'المدفوع' : 'Paid'}: {money(statement.paidMinor)}
        {' · '}
        {ar ? 'المتبقي' : 'Remaining'}: {money(statement.remainingMinor)}
      </p>
      <table className="pu-table">
        <thead>
          <tr>
            <th>{ar ? 'الشهر' : 'Month'}</th>
            <th>{ar ? 'الفاتورة' : 'Bill'}</th>
            <th>{ar ? 'المدفوع' : 'Paid'}</th>
            <th>{ar ? 'المتبقي' : 'Remaining'}</th>
            <th>{ar ? 'الرصيد' : 'Balance'}</th>
          </tr>
        </thead>
        <tbody>
          {statement.bills.length ? (
            statement.bills.map((bill) => {
              const remaining = (BigInt(bill.amountMinor) - BigInt(bill.paidMinor)).toString();
              balance += BigInt(remaining);
              return (
                <tr key={bill.id}>
                  <td>{periodLabel(bill.periodYear, bill.periodMonth, ar)}</td>
                  <td>{money(bill.amountMinor)}</td>
                  <td>{money(bill.paidMinor)}</td>
                  <td>{money(remaining)}</td>
                  <td>{money(balance.toString())}</td>
                </tr>
              );
            })
          ) : (
            <tr>
              <td colSpan={5}>{ar ? 'لا فواتير مسجّلة لهذا الحساب.' : 'No bills recorded for this account.'}</td>
            </tr>
          )}
        </tbody>
      </table>
      {statement.payments.length ? (
        <table className="pu-table">
          <thead>
            <tr>
              <th>{ar ? 'تاريخ الدفع' : 'Paid on'}</th>
              <th>{ar ? 'الشهر' : 'Month'}</th>
              <th>{ar ? 'المبلغ' : 'Amount'}</th>
              <th>{ar ? 'المرجع' : 'Reference'}</th>
            </tr>
          </thead>
          <tbody>
            {statement.payments.map((payment) => (
              <tr key={payment.id}>
                <td>{payment.paidOn}</td>
                <td>{periodLabel(payment.periodYear, payment.periodMonth, ar)}</td>
                <td>{money(payment.amountMinor)}</td>
                <td>{payment.reference || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </article>
  );
}
