import { formatMoney } from '@/lib/format';
import { PropertyUtilitiesPrintActions } from '@/components/property-utilities-print-actions';
import { utilityReportSubtitle } from '@/lib/property-utilities-report';
import { periodLabel, utilityRemainingMinor, type UtilityAccountRow, type UtilityBoard, type UtilityQuery } from '@/lib/property-utilities-shared';
import '@/app/property-utilities.css';

function groupAccounts(accounts: UtilityAccountRow[]): Array<[string, UtilityAccountRow[]]> {
  const map = new Map<string, UtilityAccountRow[]>();
  for (const account of accounts) {
    map.set(account.propertyId, [...(map.get(account.propertyId) ?? []), account]);
  }
  return [...map.entries()];
}

function stamp(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function PropertyUtilitiesPrint({
  board,
  locale,
  query,
  search,
  issuedAt,
  printedBy,
  verifyUrl,
  qrSvg,
}: {
  board: UtilityBoard;
  locale: 'ar' | 'en';
  query: UtilityQuery;
  search: string;
  issuedAt: string;
  printedBy: string;
  verifyUrl: string;
  qrSvg: string;
}) {
  const ar = locale === 'ar';
  const money = (amount: string, currency = board.summary.currency) => formatMoney(amount, currency, locale);
  const groups = groupAccounts(board.accounts);
  const showBills = query.view !== 'payments' && board.bills.length > 0;
  const showPayments = board.payments.length > 0;

  return (
    <article className="pu pu-print">
      <PropertyUtilitiesPrintActions locale={locale} query={search} />
      <header className="pu-print-letterhead">
        <img src="/brand/bhd-official-symbol.svg" alt="BHD" width={118} height={38} />
        <div>
          <p className="pu-print-kicker">BHD R · {ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'}</p>
          <h1>{ar ? 'تقرير حسابات خدمات العقارات' : 'Property service account report'}</h1>
          <p className="pu-lead">{utilityReportSubtitle(board, locale, query)}</p>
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
        {ar ? 'الحسابات' : 'Accounts'}: {board.summary.accounts}
        {' · '}
        {ar ? 'المتبقي' : 'Remaining'}: {money(
          board.accounts
            .reduce(
              (sum, account) =>
                sum + BigInt(account.billingMode === 'prepaid' ? '0' : utilityRemainingMinor(account.billedMinor, account.paidMinor)),
              0n,
            )
            .toString(),
        )}
        {' · '}
        {ar ? 'المدفوع' : 'Paid'}: {money(board.summary.paidMinor)}
      </p>

      {groups.length === 0 ? (
        <p className="pu-muted">{ar ? 'لا حسابات خدمة مطابقة للطباعة.' : 'No matching service accounts to print.'}</p>
      ) : (
        groups.map(([propertyId, accounts]) => {
          const first = accounts[0]!;
          return (
            <section key={propertyId} className="pu-print-block">
              <h2>
                {ar ? first.propertyNameAr : first.propertyNameEn}
                {' · '}
                {ar ? 'رقم المبنى' : 'Building'} {first.buildingNumber}
              </h2>
              <table>
                <thead>
                  <tr>
                    <th>{ar ? 'الوحدة' : 'Unit'}</th>
                    <th>{ar ? 'الخدمة' : 'Service'}</th>
                    <th>{ar ? 'رقم الحساب' : 'Account'}</th>
                    <th>{ar ? 'العداد' : 'Meter'}</th>
                    <th>{ar ? 'نوع الدفع' : 'Billing'}</th>
                    <th>{ar ? 'المتبقي' : 'Remaining'}</th>
                    <th>{ar ? 'آخر دفعة' : 'Last payment'}</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((account) => (
                    <tr key={account.id}>
                      <td>{account.unitCode || (ar ? 'المبنى' : 'Building')}</td>
                      <td>{ar ? account.serviceAr : account.serviceEn}</td>
                      <td>
                        <bdi dir="ltr">{account.accountNumber || '—'}</bdi>
                      </td>
                      <td>
                        <bdi dir="ltr">{account.meterNumber || '—'}</bdi>
                      </td>
                      <td>
                        {account.billingMode === 'prepaid'
                          ? ar
                            ? 'مسبق الدفع'
                            : 'Prepaid'
                          : ar
                            ? 'آجل الدفع'
                            : 'Postpaid'}
                      </td>
                      <td>
                        {account.billingMode === 'prepaid'
                          ? money('0', account.currency)
                          : money(utilityRemainingMinor(account.billedMinor, account.paidMinor), account.currency)}
                      </td>
                      <td>{account.lastPaidOn || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })
      )}

      {showBills ? (
        <section className="pu-print-block">
          <h2>{ar ? 'الفواتير' : 'Bills'}</h2>
          <table>
            <thead>
              <tr>
                <th>{ar ? 'الشهر' : 'Month'}</th>
                <th>{ar ? 'المبنى' : 'Building'}</th>
                <th>{ar ? 'الوحدة' : 'Unit'}</th>
                <th>{ar ? 'الخدمة' : 'Service'}</th>
                <th>{ar ? 'الحساب' : 'Account'}</th>
                <th>{ar ? 'المبلغ' : 'Amount'}</th>
                <th>{ar ? 'المدفوع' : 'Paid'}</th>
                <th>{ar ? 'المتبقي' : 'Remaining'}</th>
              </tr>
            </thead>
            <tbody>
              {board.bills.map((bill) => (
                <tr key={bill.id}>
                  <td>{periodLabel(bill.periodYear, bill.periodMonth, ar)}</td>
                  <td>{bill.buildingNumber}</td>
                  <td>{bill.unitCode || '—'}</td>
                  <td>{ar ? bill.serviceAr : bill.serviceEn}</td>
                  <td>
                    <bdi dir="ltr">{bill.accountNumber || '—'}</bdi>
                  </td>
                  <td>{money(bill.amountMinor, bill.currency)}</td>
                  <td>{money(bill.paidMinor, bill.currency)}</td>
                  <td>{money(utilityRemainingMinor(bill.amountMinor, bill.paidMinor), bill.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {showPayments ? (
        <section className="pu-print-block">
          <h2>{ar ? 'المدفوعات' : 'Payments'}</h2>
          <table>
            <thead>
              <tr>
                <th>{ar ? 'تاريخ الدفع' : 'Paid on'}</th>
                <th>{ar ? 'المبنى' : 'Building'}</th>
                <th>{ar ? 'الوحدة' : 'Unit'}</th>
                <th>{ar ? 'الخدمة' : 'Service'}</th>
                <th>{ar ? 'الحساب' : 'Account'}</th>
                <th>{ar ? 'الشهر' : 'Month'}</th>
                <th>{ar ? 'المبلغ' : 'Amount'}</th>
              </tr>
            </thead>
            <tbody>
              {board.payments.map((payment) => (
                <tr key={payment.id}>
                  <td>{payment.paidOn}</td>
                  <td>{payment.buildingNumber}</td>
                  <td>{payment.unitCode || '—'}</td>
                  <td>{ar ? payment.serviceAr : payment.serviceEn}</td>
                  <td>
                    <bdi dir="ltr">{payment.accountNumber || '—'}</bdi>
                  </td>
                  <td>{periodLabel(payment.periodYear, payment.periodMonth, ar)}</td>
                  <td>{money(payment.amountMinor, payment.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </article>
  );
}
