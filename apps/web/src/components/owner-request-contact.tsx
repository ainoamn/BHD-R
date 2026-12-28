import { opsValueLabel } from '@/lib/ops-localized-values';
import type { OwnerTenantRequest } from '@/lib/tenant-requests-shared';

function Phone({ value }: { value: string }) {
  const dial = value.replace(/[^\d+]/g, '');
  return dial ? (
    <a className="request-contact__phone" href={`tel:${dial}`} dir="ltr">
      {value}
    </a>
  ) : (
    <bdi dir="ltr">{value}</bdi>
  );
}

export function OwnerRequestContact({
  request,
  locale,
}: {
  request: OwnerTenantRequest;
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const contact = request.contact;
  const missing = ar ? 'غير مسجل' : 'Not recorded';
  const property = ar
    ? contact?.propertyNameAr || contact?.propertyNameEn || request.propertyNameAr || request.propertyNameEn
    : contact?.propertyNameEn || contact?.propertyNameAr || request.propertyNameEn || request.propertyNameAr;
  const unitName = ar
    ? contact?.unitAr || contact?.unitEn || request.unitAr || request.unitEn
    : contact?.unitEn || contact?.unitAr || request.unitEn || request.unitAr;
  const unitCode = contact?.unitCode || request.unitCode;
  const tenant = contact?.tenantName || request.tenantName;

  return (
    <div className="request-contact">
      <section className="request-detail-section">
        <h4>{ar ? 'تفاصيل المبنى والوحدة' : 'Building and unit details'}</h4>
        <dl>
          <div>
            <dt>{ar ? 'المبنى' : 'Building'}</dt>
            <dd>
              {property || missing}
            </dd>
          </div>
          {contact?.propertySerial || contact?.propertyKind ? (
            <div>
              <dt>{ar ? 'رقم العقار ونوعه' : 'Property number and type'}</dt>
              <dd>
                {contact.propertySerial ? <bdi dir="ltr">{contact.propertySerial}</bdi> : null}
                {contact.propertySerial && contact.propertyKind ? ' · ' : null}
                {contact.propertyKind ? opsValueLabel(contact.propertyKind, locale) : null}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{ar ? 'العنوان' : 'Address'}</dt>
            <dd>{contact?.address || missing}</dd>
          </div>
          {contact?.buildingNumber ? (
            <div>
              <dt>{ar ? 'رقم المبنى' : 'Building number'}</dt>
              <dd><bdi>{contact.buildingNumber}</bdi></dd>
            </div>
          ) : null}
          <div>
            <dt>{ar ? 'الوحدة' : 'Unit'}</dt>
            <dd>
              {unitName || (!unitCode ? missing : null)}
              {unitName && unitCode && unitName !== unitCode ? ' · ' : null}
              {unitCode && unitName !== unitCode ? <bdi dir="ltr">{unitCode}</bdi> : null}
              {contact?.floor ? ` · ${ar ? 'الطابق' : 'Floor'} ${contact.floor}` : null}
            </dd>
          </div>
        </dl>
      </section>
      <section className="request-detail-section">
        <h4>{ar ? 'تفاصيل المستأجر' : 'Tenant details'}</h4>
        <dl>
          <div>
            <dt>{ar ? 'اسم المستأجر' : 'Tenant name'}</dt>
            <dd>{tenant || missing}</dd>
          </div>
          <div>
            <dt>{ar ? 'رقم الهاتف' : 'Phone number'}</dt>
            <dd>{contact?.phone ? <Phone value={contact.phone} /> : missing}</dd>
          </div>
          {contact?.altPhones.length ? (
            <div>
              <dt>{ar ? 'هاتف إضافي' : 'Additional phone'}</dt>
              <dd className="request-contact__phones">
                {contact.altPhones.map((phone) => (
                  <Phone key={phone} value={phone} />
                ))}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{ar ? 'البريد الإلكتروني' : 'Email'}</dt>
            <dd>{contact?.email ? <bdi dir="ltr">{contact.email}</bdi> : missing}</dd>
          </div>
          {contact?.leaseStartsOn && contact.leaseEndsOn ? (
            <div>
              <dt>{ar ? 'مدة عقد الإيجار' : 'Lease period'}</dt>
              <dd>
                <bdi dir="ltr">
                  {contact.leaseStartsOn} — {contact.leaseEndsOn}
                </bdi>
              </dd>
            </div>
          ) : null}
        </dl>
      </section>
    </div>
  );
}
