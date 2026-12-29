'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ApiError, browserNextMutation } from '@/lib/api';
import { OpsThFilterHeader } from '@/components/ops-th-filter-header';
import {
  emptyOpsColumnFilter,
  matchesOpsColumnFilter,
  opsColumnFilterActive,
  type OpsColumnTableFilter,
} from '@/lib/ops-column-table';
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

function scopeKey(propertyId: string, unitId: string | null) {
  return `${propertyId}:${unitId || 'building'}`;
}

function scopesOf(property: UtilityRegistryProperty, ar: boolean) {
  return [
    { unitId: null as string | null, label: ar ? 'المبنى' : 'Building' },
    ...(property.kind === 'multi_unit' || property.units.length > 1
      ? property.units.map((unit) => ({
          unitId: unit.id,
          label: `${unit.code}${ar && unit.nameAr ? ` · ${unit.nameAr}` : !ar && unit.nameEn ? ` · ${unit.nameEn}` : ''}`,
        }))
      : []),
  ];
}

type Draft = {
  accountNumber: string;
  meterNumber: string;
  billingMode: 'prepaid' | 'postpaid';
  absent: boolean;
  photoName: string;
  photoBase64: string;
};

function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      resolve(value.replace(/^data:[^;]+;base64,/, ''));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function PropertyUtilityAccountsEditor({
  locale,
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
  const [serviceFilter, setServiceFilter] = useState<string[]>([]);
  const [servicePickOpen, setServicePickOpen] = useState(false);
  const [servicePickQuery, setServicePickQuery] = useState('');
  const servicePickRef = useRef<HTMLDivElement>(null);
  const [columnFilter, setColumnFilter] = useState<OpsColumnTableFilter>(() => emptyOpsColumnFilter('service'));
  const [columnOpen, setColumnOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pickOpen, setPickOpen] = useState(false);
  const [pickQuery, setPickQuery] = useState('');
  const pickRef = useRef<HTMLDivElement>(null);
  const selectionReady = useRef(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const [savedId, setSavedId] = useState<string | null>(null);
  const [extra, setExtra] = useState<{
    propertyId: string;
    unitId: string;
    serviceCode: string;
    accountNumber: string;
    meterNumber: string;
    newService: boolean;
    nameAr: string;
    nameEn: string;
  } | null>(null);

  const load = useCallback(async (keepId?: string, keepDirty = false) => {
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
    const keys: string[] = [];
    for (const property of data.properties) {
      for (const scope of scopesOf(property, true)) keys.push(scopeKey(property.id, scope.unitId));
      for (const account of property.accounts) {
        next[account.id] = {
          accountNumber: account.accountNumber || '',
          meterNumber: account.meterNumber || '',
          billingMode: account.billingMode,
          absent: account.absent,
          photoName: '',
          photoBase64: '',
        };
      }
    }
    setDrafts((current) => {
      if (!keepId && !keepDirty) return next;
      const merged = { ...next };
      for (const [id, draft] of Object.entries(current)) {
        const saved = next[id];
        if (!saved || id === keepId) continue;
        if (keepDirty) {
          const dirty =
            draft.accountNumber !== saved.accountNumber ||
            draft.meterNumber !== saved.meterNumber ||
            draft.billingMode !== saved.billingMode ||
            draft.absent !== saved.absent ||
            Boolean(draft.photoBase64);
          if (!dirty) continue;
        }
        merged[id] = draft;
      }
      return merged;
    });
    setSelected((current) => {
      if (!selectionReady.current) {
        selectionReady.current = true;
        return new Set(keys);
      }
      const known = new Set([...current].map((key) => key.split(':')[0]));
      const nextSelected = new Set([...current].filter((key) => keys.includes(key)));
      for (const key of keys) {
        if (!known.has(key.split(':')[0] || '')) nextSelected.add(key);
      }
      return nextSelected;
    });
    return data;
  }, [propertyId]);

  useEffect(() => {
    void load().catch((caught: unknown) => {
      setError(utilityError(caught instanceof Error ? caught.message : '', ar));
    });
  }, [ar, load, tabAu]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      void load(undefined, true).catch(() => undefined);
    };
    window.addEventListener('bhd-r-ops-refresh', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('bhd-r-ops-refresh', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [load]);

  useEffect(() => {
    if (!pickOpen) return;
    const close = (event: MouseEvent) => {
      if (!pickRef.current?.contains(event.target as Node)) setPickOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [pickOpen]);

  useEffect(() => {
    if (!servicePickOpen) return;
    const close = (event: MouseEvent) => {
      if (!servicePickRef.current?.contains(event.target as Node)) setServicePickOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [servicePickOpen]);

  const properties = registry?.properties ?? [];
  const missingCount = useMemo(() => {
    let count = 0;
    for (const property of properties) {
      for (const account of property.accounts) {
        if (!account.absent && utilityAccountIncomplete(account)) count += 1;
      }
    }
    return count;
  }, [properties]);

  function draftOf(account: UtilityRegistryAccount): Draft {
    return (
      draftsRef.current[account.id] ||
      drafts[account.id] || {
        accountNumber: account.accountNumber || '',
        meterNumber: account.meterNumber || '',
        billingMode: account.billingMode,
        absent: account.absent,
        photoName: '',
        photoBase64: '',
      }
    );
  }

  function patchDraft(account: UtilityRegistryAccount, patch: Partial<Draft>) {
    setSavedId((current) => (current === account.id ? null : current));
    setDrafts((current) => {
      const base = current[account.id] ?? draftOf(account);
      const next = { ...current, [account.id]: { ...base, ...patch } };
      draftsRef.current = next;
      return next;
    });
  }

  async function save(account: UtilityRegistryAccount) {
    const draft = draftOf(account);
    setBusyId(account.id);
    setSavedId(null);
    setError(null);
    const accountNumber = draft.absent ? '' : draft.accountNumber.trim();
    const meterNumber = draft.absent ? '' : draft.meterNumber.trim();
    try {
      await browserNextMutation('/api/owner/property-utilities', {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_account',
          id: account.id,
          accountNumber,
          meterNumber,
          billingMode: draft.billingMode,
          absent: draft.absent,
        }),
      });
      if (draft.photoBase64 && !draft.absent) {
        await browserNextMutation('/api/owner/property-utilities', {
          method: 'POST',
          body: JSON.stringify({
            action: 'save_meter_photo',
            accountId: account.id,
            fileName: draft.photoName,
            dataBase64: draft.photoBase64,
          }),
        });
      }
      setRegistry((current) =>
        current
          ? {
              ...current,
              properties: current.properties.map((property) => ({
                ...property,
                accounts: property.accounts.map((row) =>
                  row.id === account.id
                    ? {
                        ...row,
                        absent: draft.absent,
                        accountNumber: accountNumber || null,
                        meterNumber: meterNumber || null,
                        billingMode: draft.billingMode,
                      }
                    : row,
                ),
              })),
            }
          : current,
      );
      patchDraft(account, {
        absent: draft.absent,
        accountNumber,
        meterNumber,
        photoName: '',
        photoBase64: '',
      });
      setSavedId(account.id);
      try {
        const data = await load(account.id);
        const fresh = data.properties.flatMap((property) => property.accounts).find((row) => row.id === account.id);
        const persisted =
          fresh &&
          fresh.absent === draft.absent &&
          (fresh.accountNumber || '') === accountNumber &&
          (fresh.meterNumber || '') === meterNumber &&
          fresh.billingMode === draft.billingMode;
        if (!persisted) {
          setSavedId(null);
          setError(ar ? 'الحفظ لم يثبت على الحساب. أعد المحاولة.' : 'The account did not keep the saved values. Try again.');
        } else {
          setSavedId(account.id);
        }
      } catch {
        /* الصف ظاهر من نتيجة الحفظ حتى لو تعذّر إعادة التحميل */
      }
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : caught instanceof Error ? caught.message : '';
      setError(utilityError(code, ar));
    } finally {
      setBusyId(null);
    }
  }

  async function markAbsent(accounts: UtilityRegistryAccount[], absent: boolean) {
    const targets = accounts.filter((account) => draftOf(account).absent !== absent);
    if (!targets.length || !registry?.canWrite) return;
    setBusyId('absent-bulk');
    setError(null);
    const ids = new Set(targets.map((account) => account.id));
    setDrafts((current) => {
      const next = { ...current };
      for (const account of targets) {
        const draft = draftOf(account);
        next[account.id] = {
          ...draft,
          absent,
          accountNumber: absent ? '' : draft.accountNumber,
          meterNumber: absent ? '' : draft.meterNumber,
        };
      }
      return next;
    });
    setRegistry((current) =>
      current
        ? {
            ...current,
            properties: current.properties.map((property) => ({
              ...property,
              accounts: property.accounts.map((account) =>
                ids.has(account.id)
                  ? {
                      ...account,
                      absent,
                      accountNumber: absent ? null : account.accountNumber,
                      meterNumber: absent ? null : account.meterNumber,
                    }
                  : account,
              ),
            })),
          }
        : current,
    );
    try {
      await browserNextMutation('/api/owner/property-utilities', {
        method: 'POST',
        body: JSON.stringify({
          action: 'set_accounts_absent',
          ids: [...ids],
          absent,
        }),
      });
      await load();
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : '';
      setError(utilityError(code, ar));
      await load().catch(() => undefined);
    } finally {
      setBusyId(null);
    }
  }

  function filteredAccounts() {
    const rows: UtilityRegistryAccount[] = [];
    for (const property of properties) {
      for (const scope of scopesOf(property, ar)) {
        if (!selected.has(scopeKey(property.id, scope.unitId))) continue;
        rows.push(...shownAccounts(visible(rowsOf(property, scope.unitId))));
      }
    }
    return rows;
  }

  function absentActions() {
    if (!registry?.canWrite) return null;
    const accounts = filteredAccounts();
    const busy = busyId === 'absent-bulk';
    const filtered = serviceFilter.length > 0 || missingOnly || opsColumnFilterActive(columnFilter);
    return (
      <div className="pu-status-actions" role="group" aria-label={ar ? 'حالة الحساب للحسابات الظاهرة' : 'Account status for the visible accounts'}>
        <span>{filtered ? (ar ? 'الحسابات الظاهرة' : 'Visible accounts') : ar ? 'كل المباني' : 'All buildings'}</span>
        <button
          type="button"
          className="pu-btn pu-btn--primary"
          disabled={busy || accounts.length === 0}
          onClick={() => void markAbsent(accounts, false)}
        >
          {ar ? 'تحديد الكل' : 'Select all'}
        </button>
        <button
          type="button"
          className="pu-btn"
          disabled={busy || accounts.length === 0}
          onClick={() => void markAbsent(accounts, true)}
        >
          {ar ? 'إلغاء التحديد' : 'Clear selection'}
        </button>
      </div>
    );
  }

  async function addExtra() {
    if (!extra) return;
    setBusyId('extra');
    setError(null);
    try {
      let serviceCode = extra.serviceCode;
      if (extra.newService) {
        const created = await browserNextMutation<{ code: string }>('/api/owner/property-utilities', {
          method: 'POST',
          body: JSON.stringify({
            action: 'add_service',
            nameAr: extra.nameAr,
            nameEn: extra.nameEn || extra.nameAr,
          }),
        });
        serviceCode = created.code;
      }
      if (!serviceCode) throw new Error('utility_invalid');
      if (extra.propertyId && (extra.accountNumber || extra.meterNumber || !extra.newService)) {
        await browserNextMutation('/api/owner/property-utilities', {
          method: 'POST',
          body: JSON.stringify({
            action: 'save_account',
            propertyId: extra.propertyId,
            unitId: extra.unitId || undefined,
            serviceCode,
            accountNumber: extra.accountNumber,
            meterNumber: extra.meterNumber,
          }),
        });
      }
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
    const rows = serviceFilter.length
      ? accounts.filter((account) => serviceFilter.includes(account.serviceCode))
      : accounts;
    if (!missingOnly) return rows;
    return rows.filter((account) => !account.absent && utilityAccountIncomplete(account));
  }

  function columnValues(account: UtilityRegistryAccount) {
    const draft = draftOf(account);
    const incomplete =
      !draft.absent &&
      utilityAccountIncomplete({
        serviceCode: account.serviceCode,
        accountNumber: draft.accountNumber,
        meterNumber: draft.meterNumber,
      });
    return {
      service: account.serviceCode,
      account: draft.absent ? '' : draft.accountNumber,
      meter: draft.absent ? '' : draft.meterNumber,
      billing: draft.billingMode,
      photo: account.meterPhotoAssetId || draft.photoBase64 ? 'yes' : 'no',
      absent: draft.absent ? 'inactive' : 'active',
      status: draft.absent ? 'inactive' : incomplete ? 'incomplete' : 'complete',
    };
  }

  function shownAccounts(accounts: UtilityRegistryAccount[]) {
    const columns = [
      { key: 'service', format: 'status' },
      { key: 'account' },
      { key: 'meter' },
      { key: 'billing', format: 'status' },
      { key: 'photo', format: 'status' },
      { key: 'absent', format: 'status' },
      { key: 'status', format: 'status' },
    ];
    const matched = accounts.filter((account) =>
      matchesOpsColumnFilter(columnValues(account), columnFilter, columns, (item, key) => item[key]),
    );
    if (!columnFilter.sortKey) return matched;
    const dir = columnFilter.sortDir === 'asc' ? 1 : -1;
    return [...matched].sort((left, right) => {
      const leftValue = columnValues(left)[columnFilter.sortKey as keyof ReturnType<typeof columnValues>] ?? '';
      const rightValue = columnValues(right)[columnFilter.sortKey as keyof ReturnType<typeof columnValues>] ?? '';
      return (
        leftValue.localeCompare(rightValue, ar ? 'ar' : 'en', { numeric: true, sensitivity: 'base' }) * dir
      );
    });
  }

  const allScopeKeys = useMemo(() => {
    const keys: string[] = [];
    for (const property of properties) {
      for (const scope of scopesOf(property, ar)) keys.push(scopeKey(property.id, scope.unitId));
    }
    return keys;
  }, [ar, properties]);

  const pickOptions = useMemo(() => {
    const query = pickQuery.trim().toLowerCase();
    const rows: Array<{ key: string; propertyId: string; label: string; group: string }> = [];
    for (const property of properties) {
      const group = ar ? property.nameAr : property.nameEn;
      for (const scope of scopesOf(property, ar)) {
        const label = `${group} — ${scope.label}`;
        if (query && !label.toLowerCase().includes(query) && !property.buildingNumber.toLowerCase().includes(query)) {
          continue;
        }
        rows.push({ key: scopeKey(property.id, scope.unitId), propertyId: property.id, label, group });
      }
    }
    return rows;
  }, [ar, pickQuery, properties]);

  function toggleScope(key: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  return (
    <section className="pu" aria-label={title}>
      <header className="pu-head">
        <div>
          <h1>{title}</h1>
          <p>
            {ar
              ? 'كل وحدة لها حسابات كهرباء وماء وإنترنت وغاز وبقية الخدمات. الصفحتان تعرضان الحسابات نفسها وأرقامها وحالتها. الحالة توضّح إن كان الحساب مفعّلاً ومكتملاً أو فيه نواقص أو غير مفعّل.'
              : 'Each unit has its own electricity, water, internet, gas, and other service accounts. Both pages show the same accounts, numbers, and status. Status shows whether the account is active and complete, has gaps, or is inactive.'}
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

      {registry ? (
        <div className="pu-filters">
          <div className="pu-combo" ref={servicePickRef}>
            <button
              type="button"
              className="pu-btn pu-combo__btn"
              aria-expanded={servicePickOpen}
              onClick={() => setServicePickOpen((open) => !open)}
            >
              {serviceFilter.length === 0
                ? ar
                  ? 'كل الخدمات'
                  : 'All services'
                : ar
                  ? `${serviceFilter.length} خدمات`
                  : `${serviceFilter.length} services`}
            </button>
            {servicePickOpen ? (
              <div className="pu-combo__panel" role="listbox" aria-multiselectable="true">
                <input
                  value={servicePickQuery}
                  onChange={(event) => setServicePickQuery(event.target.value)}
                  placeholder={ar ? 'ابحث عن خدمة' : 'Search service'}
                  autoFocus
                />
                <div className="pu-combo__actions">
                  <button type="button" className="pu-btn" onClick={() => setServiceFilter([])}>
                    {ar ? 'كل الخدمات' : 'All services'}
                  </button>
                </div>
                <div className="pu-combo__list">
                  {registry.services
                    .filter((service) => {
                      const query = servicePickQuery.trim().toLowerCase();
                      if (!query) return true;
                      return `${serviceName(service, ar)} ${service.code}`.toLowerCase().includes(query);
                    })
                    .map((service) => (
                      <label key={service.code} className="pu-check">
                        <input
                          type="checkbox"
                          checked={serviceFilter.includes(service.code)}
                          onChange={(event) =>
                            setServiceFilter((current) =>
                              event.target.checked
                                ? [...current, service.code]
                                : current.filter((code) => code !== service.code),
                            )
                          }
                        />
                        {serviceName(service, ar)}
                      </label>
                    ))}
                </div>
              </div>
            ) : null}
          </div>
          <div className="pu-combo" ref={pickRef}>
            <button
              type="button"
              className="pu-btn pu-combo__btn"
              aria-expanded={pickOpen}
              onClick={() => setPickOpen((open) => !open)}
            >
              {selected.size === allScopeKeys.length
                ? ar
                  ? 'كل المباني والوحدات'
                  : 'All buildings and units'
                : ar
                  ? `${selected.size} محدد`
                  : `${selected.size} selected`}
            </button>
            {pickOpen ? (
              <div className="pu-combo__panel" role="listbox" aria-multiselectable="true">
                <input
                  value={pickQuery}
                  onChange={(event) => setPickQuery(event.target.value)}
                  placeholder={ar ? 'ابحث عن مبنى أو وحدة' : 'Search building or unit'}
                  autoFocus
                />
                <div className="pu-combo__actions">
                  <button type="button" className="pu-btn" onClick={() => setSelected(new Set(allScopeKeys))}>
                    {ar ? 'تحديد الكل' : 'Select all'}
                  </button>
                  <button type="button" className="pu-btn" onClick={() => setSelected(new Set())}>
                    {ar ? 'إلغاء التحديد' : 'Clear selection'}
                  </button>
                </div>
                <div className="pu-combo__list">
                  {pickOptions.map((option) => (
                    <label key={option.key} className="pu-check">
                      <input
                        type="checkbox"
                        checked={selected.has(option.key)}
                        onChange={(event) => toggleScope(option.key, event.target.checked)}
                      />
                      {option.label}
                    </label>
                  ))}
                  {pickOptions.length === 0 ? (
                    <p className="pu-muted">{ar ? 'لا نتائج مطابقة.' : 'No matching results.'}</p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
          {absentActions()}
          {opsColumnFilterActive(columnFilter) ? (
            <button
              type="button"
              className="pu-btn"
              onClick={() => {
                setColumnFilter(emptyOpsColumnFilter('service'));
                setColumnOpen(null);
              }}
            >
              {ar ? 'مسح التصفية' : 'Clear filters'}
            </button>
          ) : null}
          {registry.canWrite ? (
            <button
              type="button"
              className="pu-btn"
              onClick={() =>
                setExtra({
                  propertyId: properties[0]?.id || propertyId || '',
                  unitId: '',
                  serviceCode: '',
                  accountNumber: '',
                  meterNumber: '',
                  newService: true,
                  nameAr: '',
                  nameEn: '',
                })
              }
            >
              {ar ? 'خدمة جديدة' : 'New service'}
            </button>
          ) : null}
        </div>
      ) : null}

      {registry && selected.size === 0 ? (
        <p className="pu-muted">{ar ? 'حدّد مبنى أو وحدة لعرض حساباتها.' : 'Select a building or unit to show its accounts.'}</p>
      ) : null}

      {error ? (
        <p className="pu-error" role="alert">
          {error}
        </p>
      ) : null}
      {!registry && !error ? <p className="pu-muted">{ar ? 'جارٍ تحميل الحسابات…' : 'Loading accounts…'}</p> : null}

      {properties.map((property) => {
        const scopes = scopesOf(property, ar).filter((scope) => selected.has(scopeKey(property.id, scope.unitId)));
        if (!scopes.length) return null;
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
            </header>
            {scopes.map((scope) => {
              const source = visible(rowsOf(property, scope.unitId));
              const accounts = shownAccounts(source);
              if ((missingOnly || serviceFilter.length > 0) && source.length === 0) return null;
              if (accounts.length === 0 && !(opsColumnFilterActive(columnFilter) && source.length > 0)) return null;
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
                            newService: false,
                            nameAr: '',
                            nameEn: '',
                          })
                        }
                      >
                        {ar ? 'حساب إضافي' : 'Extra account'}
                      </button>
                    ) : null}
                  </div>
                  <div className="pu-table-wrap">
                    <table className="pu-table pu-table--filters">
                      <thead>
                        <tr>
                          <OpsThFilterHeader
                            label={ar ? 'الخدمة' : 'Service'}
                            columnKey="service"
                            kind="select"
                            ar={ar}
                            filter={columnFilter}
                            openKey={columnOpen}
                            openId={`${property.id}:${scope.unitId || 'building'}:service`}
                            selectOptions={(registry?.services ?? []).map((service) => ({
                              value: service.code,
                              ar: serviceName(service, true),
                              en: serviceName(service, false),
                            }))}
                            onOpenKey={setColumnOpen}
                            onFilterChange={setColumnFilter}
                          />
                          <OpsThFilterHeader
                            label={ar ? 'رقم الحساب' : 'Account'}
                            columnKey="account"
                            kind="text"
                            ar={ar}
                            filter={columnFilter}
                            openKey={columnOpen}
                            openId={`${property.id}:${scope.unitId || 'building'}:account`}
                            onOpenKey={setColumnOpen}
                            onFilterChange={setColumnFilter}
                          />
                          <OpsThFilterHeader
                            label={ar ? 'العداد' : 'Meter'}
                            columnKey="meter"
                            kind="text"
                            ar={ar}
                            filter={columnFilter}
                            openKey={columnOpen}
                            openId={`${property.id}:${scope.unitId || 'building'}:meter`}
                            onOpenKey={setColumnOpen}
                            onFilterChange={setColumnFilter}
                          />
                          <OpsThFilterHeader
                            label={ar ? 'الدفع' : 'Billing'}
                            columnKey="billing"
                            kind="select"
                            ar={ar}
                            filter={columnFilter}
                            openKey={columnOpen}
                            openId={`${property.id}:${scope.unitId || 'building'}:billing`}
                            selectOptions={[
                              { value: 'postpaid', ar: 'آجل', en: 'Postpaid' },
                              { value: 'prepaid', ar: 'مسبق', en: 'Prepaid' },
                            ]}
                            onOpenKey={setColumnOpen}
                            onFilterChange={setColumnFilter}
                          />
                          <OpsThFilterHeader
                            label={ar ? 'صورة العداد' : 'Meter photo'}
                            columnKey="photo"
                            kind="select"
                            ar={ar}
                            filter={columnFilter}
                            openKey={columnOpen}
                            openId={`${property.id}:${scope.unitId || 'building'}:photo`}
                            selectOptions={[
                              { value: 'yes', ar: 'مرفقة', en: 'Attached' },
                              { value: 'no', ar: 'بدون صورة', en: 'No photo' },
                            ]}
                            onOpenKey={setColumnOpen}
                            onFilterChange={setColumnFilter}
                          />
                          <OpsThFilterHeader
                            label={ar ? 'حالة الحساب' : 'Account status'}
                            columnKey="absent"
                            kind="select"
                            ar={ar}
                            filter={columnFilter}
                            openKey={columnOpen}
                            openId={`${property.id}:${scope.unitId || 'building'}:absent`}
                            selectOptions={[
                              { value: 'active', ar: 'مفعل', en: 'Active' },
                              { value: 'inactive', ar: 'غير مفعل', en: 'Inactive' },
                            ]}
                            onOpenKey={setColumnOpen}
                            onFilterChange={setColumnFilter}
                          />
                          <OpsThFilterHeader
                            label={ar ? 'الحالة' : 'Status'}
                            columnKey="status"
                            kind="select"
                            ar={ar}
                            filter={columnFilter}
                            openKey={columnOpen}
                            openId={`${property.id}:${scope.unitId || 'building'}:status`}
                            selectOptions={[
                              { value: 'complete', ar: 'مفعل ومكتمل', en: 'Active and complete' },
                              { value: 'incomplete', ar: 'نواقص', en: 'Has gaps' },
                              { value: 'inactive', ar: 'غير مفعل', en: 'Inactive' },
                            ]}
                            onOpenKey={setColumnOpen}
                            onFilterChange={setColumnFilter}
                          />
                          {registry?.canWrite ? <th className="pu-save-col">{ar ? 'حفظ' : 'Save'}</th> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {accounts.length ? accounts.map((account) => {
                          const draft = draftOf(account);
                          const incomplete =
                            !draft.absent &&
                            utilityAccountIncomplete({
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
                                  disabled={!registry?.canWrite || draft.absent}
                                  onChange={(event) => patchDraft(account, { accountNumber: event.target.value })}
                                />
                              </td>
                              <td data-label={ar ? 'العداد' : 'Meter'}>
                                <input
                                  dir="ltr"
                                  value={draft.meterNumber}
                                  disabled={!registry?.canWrite || draft.absent}
                                  onChange={(event) => patchDraft(account, { meterNumber: event.target.value })}
                                />
                              </td>
                              <td data-label={ar ? 'الدفع' : 'Billing'}>
                                <select
                                  value={draft.billingMode}
                                  disabled={!registry?.canWrite}
                                  onChange={(event) =>
                                    patchDraft(account, {
                                      billingMode: event.target.value === 'prepaid' ? 'prepaid' : 'postpaid',
                                    })
                                  }
                                >
                                  <option value="postpaid">{ar ? 'آجل' : 'Postpaid'}</option>
                                  <option value="prepaid">{ar ? 'مسبق' : 'Prepaid'}</option>
                                </select>
                              </td>
                              <td data-label={ar ? 'صورة العداد' : 'Meter photo'}>
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  disabled={!registry?.canWrite || draft.absent}
                                  onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    if (!file) return;
                                    void fileBase64(file).then((photoBase64) => {
                                      patchDraft(account, { photoName: file.name, photoBase64 });
                                    });
                                  }}
                                />
                                {account.meterPhotoAssetId ? (
                                  <span className="pu-muted">{ar ? 'مرفقة' : 'Attached'}</span>
                                ) : null}
                              </td>
                              <td data-label={ar ? 'حالة الحساب' : 'Account status'}>
                                <label className={`pu-status-toggle${draft.absent ? '' : ' is-on'}`}>
                                  <input
                                    type="checkbox"
                                    checked={!draft.absent}
                                    disabled={!registry?.canWrite || busyId === 'absent-bulk'}
                                    onChange={(event) => patchDraft(account, { absent: !event.target.checked })}
                                  />
                                  <span>{draft.absent ? (ar ? 'غير مفعل' : 'Inactive') : ar ? 'مفعل' : 'Active'}</span>
                                </label>
                              </td>
                              <td data-label={ar ? 'الحالة' : 'Status'}>
                                <span className={`pu-badge${draft.absent || incomplete ? '' : ' pu-badge--ok'}`}>
                                  {draft.absent
                                    ? ar
                                      ? 'غير مفعل'
                                      : 'Inactive'
                                    : incomplete
                                      ? ar
                                        ? 'نواقص'
                                        : 'Has gaps'
                                      : ar
                                        ? 'مفعل ومكتمل'
                                        : 'Active and complete'}
                                </span>
                              </td>
                              {registry?.canWrite ? (
                                <td className="pu-save-col" data-label={ar ? 'حفظ' : 'Save'}>
                                  <button
                                    type="button"
                                    className="pu-btn pu-btn--primary"
                                    disabled={busyId === account.id}
                                    onClick={() => void save(account)}
                                  >
                                    {busyId === account.id
                                      ? ar
                                        ? 'جارٍ الحفظ…'
                                        : 'Saving…'
                                      : savedId === account.id
                                        ? ar
                                          ? 'تم الحفظ'
                                          : 'Saved'
                                        : ar
                                          ? 'حفظ الحساب'
                                          : 'Save account'}
                                  </button>
                                </td>
                              ) : null}
                            </tr>
                          );
                        }) : (
                          <tr>
                            <td colSpan={registry?.canWrite ? 8 : 7}>
                              {ar ? 'لا نتائج مطابقة للتصفية.' : 'No rows match these filters.'}
                            </td>
                          </tr>
                        )}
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
              <h2 id="pu-extra-title">
                {extra.newService ? (ar ? 'خدمة جديدة' : 'New service') : ar ? 'حساب خدمة إضافي' : 'Extra service account'}
              </h2>
              <button type="button" className="pu-btn" onClick={() => setExtra(null)}>
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
            <div className="pu-dialog__grid">
              <label>
                {ar ? 'الخدمة' : 'Service'}
                <select
                  value={extra.newService ? '__new__' : extra.serviceCode}
                  onChange={(event) =>
                    setExtra({
                      ...extra,
                      newService: event.target.value === '__new__',
                      serviceCode: event.target.value === '__new__' ? '' : event.target.value,
                    })
                  }
                >
                  {registry.services.map((service) => (
                    <option key={service.code} value={service.code}>
                      {serviceName(service, ar)}
                    </option>
                  ))}
                  <option value="__new__">{ar ? 'خدمة جديدة' : 'New service'}</option>
                </select>
              </label>
              {extra.newService ? (
                <>
                  <label>
                    {ar ? 'اسم الخدمة' : 'Service name'}
                    <input
                      value={extra.nameAr}
                      required
                      onChange={(event) => setExtra({ ...extra, nameAr: event.target.value })}
                    />
                  </label>
                  <label>
                    {ar ? 'الاسم بالإنجليزية' : 'English name'}
                    <input
                      value={extra.nameEn}
                      onChange={(event) => setExtra({ ...extra, nameEn: event.target.value })}
                    />
                  </label>
                </>
              ) : null}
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
