import { formatMoney } from '@/lib/format';
import { PropertyUtilitiesPrintActions } from '@/components/property-utilities-print-actions';
import { periodLabel, utilityStatementLines, type UtilityStatement } from '@/lib/property-utilities-shared';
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
  part = 'both',
}: {
  statement: UtilityStatement;
  locale: 'ar' | 'en';
  search: string;
  issuedAt: string;
  printedBy: string;
  verifyUrl: string;
  qrSvg: string;
  part?: 'statement' | 'report' | 'both';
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
  const lines = utilityStatementLines(statement);

  return (
    <article className="pu pu-print">
      <PropertyUtilitiesPrintActions locale={locale} query={search} />
      <header className="pu-print-letterhead">
        <img src="/brand/bhd-official-symbol.svg" alt="BHD" width={118} height={38} />
        <div>
          <p className="pu-print-kicker">BHD R · {ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'}</p>
          <h1>
            {part === 'report'
              ? ar
                ? 'تقرير تعديل فواتير الخدمة'
                : 'Service bill edit report'
              : part === 'both'
                ? ar
                  ? 'كشف حساب فواتير الخدمة وتقرير التعديل'
                  : 'Service bill statement and edit report'
                : ar
                  ? 'كشف حساب فواتير الخدمة'
                  : 'Service bill account statement'}
          </h1>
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
      {part !== 'report' ? (
      <table className="pu-table pu-table--statement">
        <thead>
          <tr>
            <th>{ar ? 'التاريخ' : 'Date'}</th>
            <th>{ar ? 'البيان' : 'Description'}</th>
            <th>{ar ? 'مدين' : 'Debit'}</th>
            <th>{ar ? 'دائن' : 'Credit'}</th>
            <th>{ar ? 'الرصيد' : 'Balance'}</th>
          </tr>
        </thead>
        <tbody>
          {lines.length ? (
            lines.map((line) => (
              <tr key={line.key}>
                <td>
                  <bdi dir="ltr">{line.date}</bdi>
                </td>
                <td>{ar ? line.descriptionAr : line.descriptionEn}</td>
                <td>{BigInt(line.debitMinor) > 0n ? money(line.debitMinor) : '—'}</td>
                <td>{BigInt(line.creditMinor) > 0n ? money(line.creditMinor) : '—'}</td>
                <td>{money(line.balanceMinor)}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={5}>{ar ? 'لا حركات مسجّلة لهذا الحساب.' : 'No movements recorded for this account.'}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>{ar ? 'الإجمالي' : 'Total'}</td>
            <td>{money(statement.billedMinor)}</td>
            <td>{money(statement.paidMinor)}</td>
            <td>{money(statement.remainingMinor)}</td>
          </tr>
        </tfoot>
      </table>
      ) : null}
      {part !== 'statement' ? (
        <table className={`pu-table pu-table--statement${part === 'both' ? ' pu-print-break' : ''}`}>
          <thead>
            <tr>
              <th>{ar ? 'الشهر' : 'Month'}</th>
              <th>{ar ? 'العملية' : 'Action'}</th>
              <th>{ar ? 'من' : 'From'}</th>
              <th>{ar ? 'إلى' : 'To'}</th>
              <th>{ar ? 'بواسطة' : 'By'}</th>
              <th>{ar ? 'الوقت' : 'Time'}</th>
            </tr>
          </thead>
          <tbody>
            {statement.revisions.length ? (
              statement.revisions.map((row) => (
                <tr key={row.id}>
                  <td>{periodLabel(row.periodYear, row.periodMonth, ar)}</td>
                  <td>{row.action === 'created' ? (ar ? 'إدخال' : 'Entered') : ar ? 'تعديل' : 'Updated'}</td>
                  <td>{row.previousAmountMinor ? money(row.previousAmountMinor) : '—'}</td>
                  <td>{money(row.amountMinor)}</td>
                  <td>{row.changedByName || '—'}</td>
                  <td>{stamp(row.changedAt, ar)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6}>{ar ? 'لا تعديلات مسجّلة لهذا الحساب.' : 'No edits recorded for this account.'}</td>
              </tr>
            )}
          </tbody>
        </table>
      ) : null}
    </article>
  );
}
