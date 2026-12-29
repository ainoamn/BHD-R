'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ApiError, browserNextMutation } from '@/lib/api';
import {
  utilityAccountIncomplete,
  utilityError,
  type UtilityRegistry,
  type UtilityRegistryAccount,
  type UtilityRegistryProperty,
  type UtilityService,
} from '@/lib/property-utilities-shared';
import '@/app/property-utilities.css';

function serviceName(service: UtilityService, ar: boolean) {
  if (service.code === 'water_sewage') return ar ? 'الماء' : 'Water';
  return ar ? service.nameAr : service.nameEn;
}

function accountName(account: UtilityRegistryAccount, ar: boolean) {
  if (account.serviceCode === 'water_sewage') return ar ? 'الماء' : 'Water';
  return ar ? account.serviceAr : account.serviceEn;
}

type Draft = {
  accountNumber: string;
  meterNumber: string;
  billingMode: 'prepaid' | 'postpaid';
};

export function PropertyUtilityAccountsEditor({
  locale,
  portal,
  propertyId,
  allowExtra = false,
  missingOnlyDefault = false,
  title,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  propertyId?: string;
  allowExtra?: boolean;
  missingOnlyDefault?: boolean;
  title: string;
}) {
  const ar = locale === 'ar';
  const search = useSearchParams();
  const tabAu = search.get('au')?.trim() || '';
  const [registry, setRegistry] = useState<UtilityRegistry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [missingOnly, setMissingOnly] = useState(missingOnlyDefault);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [extra, setExtra] = useState<{
    propertyId: string;
    unitId: string;
    serviceCode: string;
    accountNumber: string;
    meterNumber: string;
  } | null>(null);

  const load = useCallback(async () => {
    const { claimProductSessionForActiveAu } = await import('@/lib/identity/client');
    await claimProductSessionForActiveAu();
    const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
    const params = new URLSearchParams({ registry: '1' });
    if (propertyId) params.set('propertyId', propertyId);
    const response = await fetch(`/api/owner/property-utilities?${params}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: tabBoundAuthHeaders({ accept: 'application/json' }),
    });
    const data = (await response.json()) as UtilityRegistry & { error?: { code?: string } };
    if (!response.ok) throw new Error(data.error?.code || 'update_failed');
    setRegistry(data);
    const next: Record<string, Draft> = {};
    for (const property of data.properties) {
      for (const account of property.accounts) {
        next[account.id] = {
          accountNumber: account.accountNumber || '',
          meterNumber: account.meterNumber || '',
          billingMode: account.billingMode,
        };
      }
    }
    setDrafts(next);
  }, [propertyId]);

  useEffect(() => {
    void load().catch((caught: unknown) => {
      setError(utilityError(caught instanceof Error ? caught.message : '', ar));
    });
  }, [ar, load, tabAu]);

  const properties = registry?.properties ?? [];
  const missingCount = useMemo(() => {
    let count = 0;
    for (const property of properties) {
      for (const account of property.accounts) {
        if (utilityAccountIncomplete(account)) count += 1;
      }
    }
    return count;
  }, [properties]);

  async function save(account: UtilityRegistryAccount) {
    const draft = drafts[account.id];
    if (!draft) return;
    setBusyId(account.id);
    setError(null);
    try {
      await browserNextMutation('/api/owner/property-utilities', {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_account',
          id: account.id,
          accountNumber: draft.accountNumber,
          meterNumber: draft.meterNumber,
          billingMode: draft.billingMode,
        }),
      });
      await load();
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : '';
      setError(utilityError(code, ar));
    } finally {
      setBusyId(null);
    }
  }

  async function addExtra() {
    if (!extra?.serviceCode) return;
    setBusyId('extra');
    setError(null);
    try {
      await browserNextMutation('/api/owner/property-utilities', {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_account',
          propertyId: extra.propertyId,
          unitId: extra.unitId || undefined,
          serviceCode: extra.serviceCode,
          accountNumber: extra.accountNumber,
          meterNumber: extra.meterNumber,
        }),
      });
      setExtra(null);
      await load();
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : '';
      setError(utilityError(code, ar));
    } finally {
      setBusyId(null);
    }
  }

  function rowsOf(property: UtilityRegistryProperty, unitId: string | null) {
    return property.accounts.filter((account) => (account.unitId || null) === unitId);
  }

  function visible(accounts: UtilityRegistryAccount[]) {
    if (!missingOnly) return accounts;
    return accounts.filter((account) => utilityAccountIncomplete(account));
  }

  return (
    <section className="pu" aria-label={title}>
      <header className="pu-head">
        <div>
          <h1>{title}</h1>
          <p>
            {ar
              ? 'كل وحدة لها حسابات كهرباء وماء وإنترنت وغاز وبقية الخدمات. الحساب بلا رقم أو بلا عداد يظهر ناقصاً ويمكن تعبئته هنا.'
              : 'Each unit has its own electricity, water, internet, gas, and other service accounts. An account missing a number or meter can be filled here.'}
          </p>
        </div>
        <div className="pu-actions">
          <label className="pu-check">
            <input type="checkbox" checked={missingOnly} onChange={(event) => setMissingOnly(event.target.checked)} />
            {ar ? 'الناقصة فقط' : 'Missing only'}
          </label>
          {registry ? (
            <span className="pu-muted">
              {ar ? `${missingCount} حساب ناقص` : `${missingCount} incomplete accounts`}
            </span>
          ) : null}
        </div>
      </header>

      {error ? (
        <p className="pu-error" role="alert">
          {error}
        </p>
      ) : null}
      {!registry && !error ? <p className="pu-muted">{ar ? 'جارٍ تحميل الحسابات…' : 'Loading accounts…'}</p> : null}

      {properties.map((property) => {
        const scopes: Array<{ unitId: string | null; label: string }> = [
          { unitId: null, label: ar ? 'المبنى' : 'Building' },
          ...(property.kind === 'multi_unit' || property.units.length > 1
            ? property.units.map((unit) => ({
                unitId: unit.id,
                label: `${unit.code}${ar && unit.nameAr ? ` · ${unit.nameAr}` : !ar && unit.nameEn ? ` · ${unit.nameEn}` : ''}`,
              }))
            : []),
        ];
        return (
          <section key={property.id} className="pu-block">
            <header className="pu-block__head">
              <div>
                <strong>{ar ? property.nameAr : property.nameEn}</strong>
                <span>
                  {ar ? 'رقم المبنى' : 'Building'} <bdi>{property.buildingNumber}</bdi>
                  {property.units.length ? ` · ${property.units.length} ${ar ? 'وحدات' : 'units'}` : ''}
                </span>
              </div>
              {portal === 'owner' ? (
                <a className="pu-btn" href={`/${locale}/${portal}/properties/${property.id}${tabAu ? `?au=${encodeURIComponent(tabAu)}` : ''}`}>
                  {ar ? 'صفحة العقار' : 'Property page'}
                </a>
              ) : null}
            </header>
            {scopes.map((scope) => {
              const accounts = visible(rowsOf(property, scope.unitId));
              if (missingOnly && accounts.length === 0) return null;
              return (
                <div key={scope.unitId || 'building'} className="pu-scope">
                  <div className="pu-scope__head">
                    <strong>{scope.label}</strong>
                    {registry?.canWrite && allowExtra ? (
                      <button
                        type="button"
                        className="pu-btn"
                        onClick={() =>
                          setExtra({
                            propertyId: property.id,
                            unitId: scope.unitId || '',
                            serviceCode: registry.services[0]?.code || 'electricity',
                            accountNumber: '',
                            meterNumber: '',
                          })
                        }
                      >
                        {ar ? 'حساب إضافي' : 'Extra account'}
                      </button>
                    ) : null}
                  </div>
                  <div className="pu-table-wrap">
                    <table className="pu-table">
                      <thead>
                        <tr>
                          <th>{ar ? 'الخدمة' : 'Service'}</th>
                          <th>{ar ? 'رقم الحساب' : 'Account'}</th>
                          <th>{ar ? 'العداد' : 'Meter'}</th>
                          <th>{ar ? 'الدفع' : 'Billing'}</th>
                          <th>{ar ? 'الحالة' : 'Status'}</th>
                          {registry?.canWrite ? <th>{ar ? 'حفظ' : 'Save'}</th> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {accounts.map((account) => {
                          const draft = drafts[account.id] || {
                            accountNumber: '',
                            meterNumber: '',
                            billingMode: account.billingMode,
                          };
                          const incomplete = utilityAccountIncomplete({
                            serviceCode: account.serviceCode,
                            accountNumber: draft.accountNumber,
                            meterNumber: draft.meterNumber,
                          });
                          return (
                            <tr key={account.id} className={incomplete ? 'pu-row--missing' : undefined}>
                              <td data-label={ar ? 'الخدمة' : 'Service'}>{accountName(account, ar)}</td>
                              <td data-label={ar ? 'رقم الحساب' : 'Account'}>
                                <input
                                  dir="ltr"
                                  value={draft.accountNumber}
                                  disabled={!registry?.canWrite}
                                  onChange={(event) =>
                                    setDrafts((current) => ({
                                      ...current,
                                      [account.id]: { ...draft, accountNumber: event.target.value },
                                    }))
                                  }
                                />
                              </td>
                              <td data-label={ar ? 'العداد' : 'Meter'}>
                                <input
                                  dir="ltr"
                                  value={draft.meterNumber}
                                  disabled={!registry?.canWrite}
                                  onChange={(event) =>
                                    setDrafts((current) => ({
                                      ...current,
                                      [account.id]: { ...draft, meterNumber: event.target.value },
                                    }))
                                  }
                                />
                              </td>
                              <td data-label={ar ? 'الدفع' : 'Billing'}>
                                <select
                                  value={draft.billingMode}
                                  disabled={!registry?.canWrite}
                                  onChange={(event) =>
                                    setDrafts((current) => ({
                                      ...current,
                                      [account.id]: {
                                        ...draft,
                                        billingMode: event.target.value === 'prepaid' ? 'prepaid' : 'postpaid',
                                      },
                                    }))
                                  }
                                >
                                  <option value="postpaid">{ar ? 'آجل' : 'Postpaid'}</option>
                                  <option value="prepaid">{ar ? 'مسبق' : 'Prepaid'}</option>
                                </select>
                              </td>
                              <td data-label={ar ? 'الحالة' : 'Status'}>
                                <span className={`pu-badge${incomplete ? '' : ' pu-badge--ok'}`}>
                                  {incomplete ? (ar ? 'ناقص' : 'Incomplete') : ar ? 'مكتمل' : 'Complete'}
                                </span>
                              </td>
                              {registry?.canWrite ? (
                                <td data-label={ar ? 'حفظ' : 'Save'}>
                                  <button
                                    type="button"
                                    className="pu-btn pu-btn--primary"
                                    disabled={busyId === account.id}
                                    onClick={() => void save(account)}
                                  >
                                    {ar ? 'حفظ' : 'Save'}
                                  </button>
                                </td>
                              ) : null}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}

      {extra && registry ? (
        <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-extra-title">
          <form
            className="pu-dialog__card"
            onSubmit={(event) => {
              event.preventDefault();
              void addExtra();
            }}
          >
            <header>
              <h2 id="pu-extra-title">{ar ? 'حساب خدمة إضافي' : 'Extra service account'}</h2>
              <button type="button" className="pu-btn" onClick={() => setExtra(null)}>
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
            <div className="pu-dialog__grid">
              <label>
                {ar ? 'الخدمة' : 'Service'}
                <select
                  value={extra.serviceCode}
                  onChange={(event) => setExtra({ ...extra, serviceCode: event.target.value })}
                >
                  {registry.services.map((service) => (
                    <option key={service.code} value={service.code}>
                      {serviceName(service, ar)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {ar ? 'رقم الحساب' : 'Account number'}
                <input
                  dir="ltr"
                  value={extra.accountNumber}
                  onChange={(event) => setExtra({ ...extra, accountNumber: event.target.value })}
                />
              </label>
              <label>
                {ar ? 'العداد' : 'Meter'}
                <input
                  dir="ltr"
                  value={extra.meterNumber}
                  onChange={(event) => setExtra({ ...extra, meterNumber: event.target.value })}
                />
              </label>
            </div>
            <button type="submit" className="pu-btn pu-btn--primary" disabled={busyId === 'extra'}>
              {ar ? 'إضافة الحساب' : 'Add account'}
            </button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
