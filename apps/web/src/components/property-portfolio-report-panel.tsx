'use client';

import { useEffect, useMemo, useState } from 'react';
import { ModalPortal } from '@/components/modal-portal';
import { browserNextDownload, browserNextMutation } from '@/lib/api';
import { offeringFilterLabel, type PropertyOfferingFilter } from '@/lib/property-offering-channels';
import { occupancyLabel, type PropertyOpsOccupancy } from '@/lib/property-ops-status';
import {
  catalogFromBuildings,
  rulesPropertyReportIntent,
  type PropertyReportIntent,
} from '@/lib/property-portfolio-report-intent';
import {
  buildPropertyReportLines,
  defaultPropertyReportTitle,
  filterPortfolioRows,
  propertyDisplayName,
  propertyOwnerName,
  propertyReportKpis,
  propertyReportPrintHtml,
  propertyReportSheet,
  propertyReportStamp,
  propertyReportTone,
  propertyReportVisualColumns,
  propertyReportVisualRows,
  uniqueOwners,
  type PropertyReportFilters,
  type PropertyReportScope,
  type PropertyReportSourceRow,
} from '@/lib/property-portfolio-report';

const LIFECYCLE_OPTIONS = [
  { value: 'draft', ar: 'مسودة', en: 'Draft' },
  { value: 'active', ar: 'نشط', en: 'Active' },
  { value: 'inactive', ar: 'متوقف', en: 'Inactive' },
  { value: 'archived', ar: 'مؤرشف', en: 'Archived' },
] as const;

const OCCUPANCY_OPTIONS: PropertyOpsOccupancy[] = [
  'rented',
  'reserved',
  'vacant',
  'contract_ended',
  'sold',
];

const UNIT_CHIPS: Array<{ value: string; ar: string; en: string }> = [
  { value: '', ar: 'الجميع', en: 'All units' },
  { value: 'vacant', ar: 'الشاغرة', en: 'Vacant' },
  { value: 'rented', ar: 'المؤجرة', en: 'Rented' },
  { value: 'contract_ended', ar: 'المنتهية', en: 'Ended' },
];

const SCOPES: Array<{
  value: PropertyReportScope;
  ar: string;
  en: string;
  hintAr: string;
  hintEn: string;
}> = [
  {
    value: 'all',
    ar: 'المحفظة كاملة',
    en: 'Full portfolio',
    hintAr: 'كل المباني في العرض الحالي',
    hintEn: 'Every building in this view',
  },
  {
    value: 'property',
    ar: 'مبنى واحد',
    en: 'One building',
    hintAr: 'تفاصيل مبنى ووحداته',
    hintEn: 'One building and its units',
  },
  {
    value: 'owner',
    ar: 'مالك واحد',
    en: 'One owner',
    hintAr: 'كل عقارات المالك المحدد',
    hintEn: 'All buildings for one owner',
  },
  {
    value: 'status',
    ar: 'حسب الحالة',
    en: 'By status',
    hintAr: 'تصفية الحالة والنشاط',
    hintEn: 'Filter by status and activity',
  },
];

const AI_PROMPTS = [
  { ar: 'اطبع الوحدات الشاغرة', en: 'Print vacant units' },
  { ar: 'الوحدات المؤجرة', en: 'Rented units' },
  { ar: 'العقود المنتهية', en: 'Ended contracts' },
  { ar: 'كل وحدات هذا المبنى', en: 'All units in this building' },
];

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

async function loadLetterhead(): Promise<{ printedBy: string; issuedAt: string }> {
  const issuedAt = new Date().toISOString();
  try {
    const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
    const response = await fetch('/api/owner/properties/report', {
      method: 'GET',
      credentials: 'same-origin',
      headers: tabBoundAuthHeaders({ accept: 'application/json' }),
      cache: 'no-store',
    });
    if (!response.ok) return { printedBy: '', issuedAt };
    const payload = (await response.json()) as { printedBy?: string | null; issuedAt?: string };
    return {
      printedBy: payload.printedBy?.trim() || '',
      issuedAt: payload.issuedAt || issuedAt,
    };
  } catch {
    return { printedBy: '', issuedAt };
  }
}

function catalogPayload(buildings: PropertyReportSourceRow[], locale: string) {
  return catalogFromBuildings(buildings, locale).map((item, index) => {
    const row = buildings[index]!;
    return {
      id: item.id,
      nameAr: (typeof row.nameAr === 'string' ? row.nameAr : item.name).slice(0, 160),
      nameEn: (typeof row.nameEn === 'string' ? row.nameEn : item.name).slice(0, 160),
      ownerName: (item.owner === '—' ? '' : item.owner).slice(0, 160),
      occupancy: item.occupancy,
      childUnits: item.units,
    };
  });
}

export function PropertyPortfolioReportPanel({
  locale,
  offering,
  records,
  onClose,
}: {
  locale: string;
  offering: PropertyOfferingFilter;
  records: PropertyReportSourceRow[];
  onClose: () => void;
}) {
  const ar = locale === 'ar';
  const loc = ar ? 'ar' : 'en';
  const buildings = useMemo(
    () => records.filter((row) => !row.parentPropertyId && String(row.kind ?? '') !== 'unit'),
    [records],
  );
  const owners = useMemo(() => uniqueOwners(buildings), [buildings]);
  const [scope, setScope] = useState<PropertyReportScope>('all');
  const [propertyId, setPropertyId] = useState(buildings[0] ? String(buildings[0].id ?? '') : '');
  const [buildingQuery, setBuildingQuery] = useState('');
  const [ownerName, setOwnerName] = useState(owners[0] ?? '');
  const [lifecycle, setLifecycle] = useState('');
  const [occupancy, setOccupancy] = useState('');
  const [unitOccupancy, setUnitOccupancy] = useState('');
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | 'print' | 'ai' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [printedBy, setPrintedBy] = useState('');
  const [issuedAt, setIssuedAt] = useState(() => new Date().toISOString());
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiInsight, setAiInsight] = useState('');
  const [aiEngine, setAiEngine] = useState<'ai' | 'rules' | null>(null);
  const [pendingAction, setPendingAction] = useState<'print' | 'pdf' | 'xlsx' | null>(null);

  useEffect(() => {
    let alive = true;
    void loadLetterhead().then((meta) => {
      if (!alive) return;
      setPrintedBy(meta.printedBy);
      setIssuedAt(meta.issuedAt);
    });
    return () => {
      alive = false;
    };
  }, []);

  const visibleBuildings = useMemo(() => {
    const q = buildingQuery.trim();
    if (!q) return buildings;
    return buildings.filter((row) => {
      const hay = `${propertyDisplayName(row, loc)} ${propertyOwnerName(row)} ${String(row.serialNumber ?? '')}`;
      return hay.includes(q);
    });
  }, [buildingQuery, buildings, loc]);

  useEffect(() => {
    if (scope !== 'property') return;
    if (visibleBuildings.some((row) => String(row.id ?? '') === propertyId)) return;
    setPropertyId(visibleBuildings[0] ? String(visibleBuildings[0].id ?? '') : '');
  }, [propertyId, scope, visibleBuildings]);

  const filters: PropertyReportFilters = {
    scope,
    propertyId,
    ownerName,
    lifecycle,
    occupancy,
    unitOccupancy,
  };
  const selected = useMemo(() => filterPortfolioRows(buildings, filters), [buildings, filters]);
  const lines = useMemo(
    () => buildPropertyReportLines(selected, loc, unitOccupancy),
    [selected, loc, unitOccupancy],
  );
  const kpis = useMemo(() => propertyReportKpis(selected, unitOccupancy), [selected, unitOccupancy]);
  const offeringText = offeringFilterLabel(offering, loc);
  const title = defaultPropertyReportTitle(loc, offeringText);
  const printerLabel = printedBy || (ar ? 'سيُدرج اسم حسابك عند الإصدار' : 'Your account name is added on issue');
  const issuedLabel = propertyReportStamp(issuedAt, loc);
  const subtitle = useMemo(() => {
    const unitBit = unitOccupancy
      ? occupancyLabel(unitOccupancy as PropertyOpsOccupancy, loc)
      : ar
        ? 'كل الوحدات'
        : 'All units';
    if (scope === 'property') {
      const hit = buildings.find((row) => String(row.id ?? '') === propertyId);
      return ar
        ? `مبنى محدد: ${hit ? propertyDisplayName(hit, loc) : '—'} · ${unitBit}`
        : `Building: ${hit ? propertyDisplayName(hit, loc) : '—'} · ${unitBit}`;
    }
    if (scope === 'owner') {
      return ar
        ? `مالك محدد: ${ownerName || '—'} · ${unitBit}`
        : `Owner: ${ownerName || '—'} · ${unitBit}`;
    }
    if (scope === 'status') {
      const life = LIFECYCLE_OPTIONS.find((item) => item.value === lifecycle);
      const occ = occupancy
        ? occupancyLabel(occupancy as PropertyOpsOccupancy, loc)
        : ar
          ? 'كل الأنشطة'
          : 'All activity';
      return ar
        ? `حالة: ${life ? life.ar : 'كل الحالات'} · ${occ} · ${unitBit}`
        : `Status: ${life ? life.en : 'All statuses'} · ${occ} · ${unitBit}`;
    }
    return ar
      ? `المحفظة كاملة حسب عرض الصفحة الحالي · ${unitBit}`
      : `Full portfolio for the current offering view · ${unitBit}`;
  }, [ar, buildings, lifecycle, loc, occupancy, ownerName, propertyId, scope, unitOccupancy]);

  function applyIntent(intent: PropertyReportIntent) {
    setScope(intent.scope);
    if (intent.propertyId) setPropertyId(intent.propertyId);
    if (intent.ownerName) setOwnerName(intent.ownerName);
    setLifecycle(intent.lifecycle);
    setOccupancy(intent.occupancy);
    setUnitOccupancy(intent.unitOccupancy);
    setOrientation(intent.orientation);
    setAiInsight(intent.insight);
    setAiEngine(intent.engine);
    if (intent.action !== 'preview') setPendingAction(intent.action);
  }

  async function askAssistant(prompt: string) {
    const text = prompt.trim();
    if (!text) return;
    setBusy('ai');
    setError(null);
    setDone(null);
    const local = rulesPropertyReportIntent({
      locale: loc,
      prompt: text,
      buildings,
      current: { scope, propertyId, ownerName, lifecycle, occupancy, unitOccupancy },
    });
    applyIntent({ ...local, action: 'preview' });
    try {
      const intent = await browserNextMutation<PropertyReportIntent>(
        '/api/owner/properties/report/assist',
        {
          method: 'POST',
          body: JSON.stringify({
            locale: loc,
            prompt: text,
            buildings: catalogPayload(buildings, loc),
            current: { scope, propertyId, ownerName, lifecycle, occupancy, unitOccupancy },
          }),
        },
      );
      applyIntent(intent);
    } catch {
      setAiInsight(local.insight);
      setAiEngine('rules');
    } finally {
      setBusy(null);
    }
  }

  async function download(format: 'xlsx' | 'pdf') {
    if (!lines.length) return;
    setBusy(format);
    setError(null);
    setDone(null);
    try {
      const sheet = propertyReportSheet(lines, loc, title);
      const visualRows = propertyReportVisualRows(lines);
      const file = await browserNextDownload('/api/owner/properties/report', {
        locale: loc,
        format,
        orientation,
        title: sheet.title,
        subtitle,
        columns: format === 'pdf' ? propertyReportVisualColumns(loc) : sheet.columns,
        rows: format === 'pdf' ? visualRows : sheet.rows,
        rowKinds: format === 'pdf' ? lines.map((line) => line.level) : undefined,
        kpis: format === 'pdf' ? kpis : undefined,
      });
      triggerDownload(file.blob, file.filename);
      setDone(
        format === 'pdf'
          ? ar
            ? 'تم تجهيز ملف PDF بالشعار والتاريخ واسم المستخدم.'
            : 'PDF ready with logo, date, and printer name.'
          : ar
            ? 'تم تجهيز ملف Excel بترويسة التقرير.'
            : 'Excel ready with the report letterhead.',
      );
    } catch {
      setError(
        format === 'pdf'
          ? ar
            ? 'تعذّر تنزيل ملف PDF.'
            : 'Could not download the PDF file.'
          : ar
            ? 'تعذّر تنزيل ملف Excel.'
            : 'Could not download the Excel file.',
      );
    } finally {
      setBusy(null);
    }
  }

  function printReport() {
    if (!lines.length) return;
    setBusy('print');
    setError(null);
    setDone(null);
    const html = propertyReportPrintHtml({
      locale: loc,
      title,
      subtitle,
      lines,
      issuedAt,
      printedBy,
      kpis,
      orientation,
    });
    const popup = window.open('', '_blank', 'noopener,noreferrer,width=1180,height=860');
    if (!popup) {
      setBusy(null);
      setError(ar ? 'اسمح بالنوافذ المنبثقة للطباعة.' : 'Allow pop-ups to print.');
      return;
    }
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    let printed = false;
    const finish = () => {
      if (printed) return;
      printed = true;
      popup.focus();
      popup.print();
      setBusy(null);
    };
    const logo = popup.document.querySelector('img');
    if (logo && !(logo as HTMLImageElement).complete) {
      logo.addEventListener('load', finish, { once: true });
      logo.addEventListener('error', finish, { once: true });
      window.setTimeout(finish, 1200);
    } else {
      window.setTimeout(finish, 180);
    }
  }

  useEffect(() => {
    if (!pendingAction || busy === 'ai') return;
    if (!lines.length) {
      setPendingAction(null);
      setError(ar ? 'لا توجد وحدات مطابقة لهذا الطلب.' : 'No matching units for this request.');
      return;
    }
    const action = pendingAction;
    setPendingAction(null);
    if (action === 'print') printReport();
    else void download(action);
    // Run only when an assistant action is queued after filters settle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAction, lines.length, busy]);

  return (
    <ModalPortal onClose={() => !busy && onClose()}>
      <div
        className="ops-modal"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !busy) onClose();
        }}
      >
        <section
          className="ops-modal__card ops-modal__card--wide property-report-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="property-report-title"
        >
          <header className="property-report-panel__head">
            <div className="property-report-panel__brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/bhd-official-symbol.svg" alt="BHD" width={108} height={34} />
              <div>
                <span className="ops-kicker">BHD R · {ar ? 'تقرير رسمي' : 'Official report'}</span>
                <h2 id="property-report-title">
                  {ar ? 'تقارير المحفظة العقارية' : 'Property portfolio reports'}
                </h2>
                <p>
                  {ar
                    ? 'اختر المبنى ونوع الوحدات، أو اكتب طلبك للمساعد الذكي، ثم اطبع أو نزّل التقرير.'
                    : 'Choose the building and unit type, or ask the assistant, then print or download.'}
                </p>
              </div>
            </div>
            <button type="button" className="button button--quiet" disabled={Boolean(busy)} onClick={onClose}>
              {ar ? 'إغلاق' : 'Close'}
            </button>
          </header>

          <div className="property-report-panel__layout">
            <aside className="property-report-panel__setup">
              <p className="property-report-panel__step">{ar ? '1 · نطاق التقرير' : '1 · Report scope'}</p>
              <div className="property-report-panel__scopes" role="radiogroup" aria-label={ar ? 'نطاق التقرير' : 'Report scope'}>
                {SCOPES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    role="radio"
                    aria-checked={scope === item.value}
                    className={scope === item.value ? 'is-active' : undefined}
                    onClick={() => setScope(item.value)}
                  >
                    <strong>{ar ? item.ar : item.en}</strong>
                    <span>{ar ? item.hintAr : item.hintEn}</span>
                  </button>
                ))}
              </div>

              <div className="property-report-panel__filters">
                {scope === 'property' ? (
                  <>
                    <label>
                      {ar ? 'بحث عن مبنى' : 'Find a building'}
                      <input
                        type="search"
                        value={buildingQuery}
                        onChange={(event) => setBuildingQuery(event.target.value)}
                        placeholder={ar ? 'الاسم أو المالك أو الرقم' : 'Name, owner, or number'}
                      />
                    </label>
                    <label>
                      {ar ? 'المبنى' : 'Building'}
                      <select value={propertyId} onChange={(event) => setPropertyId(event.target.value)}>
                        {visibleBuildings.length ? (
                          visibleBuildings.map((row) => (
                            <option key={String(row.id)} value={String(row.id)}>
                              {propertyDisplayName(row, loc)}
                              {propertyOwnerName(row) !== '—' ? ` · ${propertyOwnerName(row)}` : ''}
                            </option>
                          ))
                        ) : (
                          <option value="">{ar ? 'لا توجد نتائج' : 'No matches'}</option>
                        )}
                      </select>
                    </label>
                  </>
                ) : null}
                {scope === 'owner' ? (
                  <label>
                    {ar ? 'المالك' : 'Owner'}
                    <select value={ownerName} onChange={(event) => setOwnerName(event.target.value)}>
                      {owners.length ? (
                        owners.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))
                      ) : (
                        <option value="">{ar ? 'لا يوجد ملاك في القائمة' : 'No owners in this list'}</option>
                      )}
                    </select>
                  </label>
                ) : null}
                {scope === 'status' ? (
                  <>
                    <label>
                      {ar ? 'حالة العقار' : 'Property status'}
                      <select value={lifecycle} onChange={(event) => setLifecycle(event.target.value)}>
                        <option value="">{ar ? 'كل الحالات' : 'All statuses'}</option>
                        {LIFECYCLE_OPTIONS.map((item) => (
                          <option key={item.value} value={item.value}>
                            {ar ? item.ar : item.en}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {ar ? 'النشاط' : 'Activity'}
                      <select value={occupancy} onChange={(event) => setOccupancy(event.target.value)}>
                        <option value="">{ar ? 'كل الأنشطة' : 'All activity'}</option>
                        {OCCUPANCY_OPTIONS.map((code) => (
                          <option key={code} value={code}>
                            {occupancyLabel(code, loc)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                ) : null}
              </div>

              <p className="property-report-panel__step">{ar ? '2 · وحدات التقرير' : '2 · Units to include'}</p>
              <div className="property-report-panel__chips" role="radiogroup" aria-label={ar ? 'وحدات التقرير' : 'Units to include'}>
                {UNIT_CHIPS.map((chip) => (
                  <button
                    key={chip.value || 'all'}
                    type="button"
                    className={unitOccupancy === chip.value ? 'is-active' : undefined}
                    onClick={() => setUnitOccupancy(chip.value)}
                  >
                    {ar ? chip.ar : chip.en}
                  </button>
                ))}
              </div>

              <p className="property-report-panel__step">{ar ? '3 · المساعد الذكي' : '3 · Smart assistant'}</p>
              <div className="property-report-panel__ai">
                <label>
                  {ar ? 'اكتب طلبك' : 'Ask in your words'}
                  <textarea
                    value={aiPrompt}
                    onChange={(event) => setAiPrompt(event.target.value)}
                    rows={3}
                    placeholder={
                      ar
                        ? 'مثال: اطبع الوحدات الشاغرة في منزل فاخر للإيجار'
                        : 'Example: print vacant units in the luxury rental house'
                    }
                  />
                </label>
                <div className="property-report-panel__chips">
                  {AI_PROMPTS.map((item) => (
                    <button
                      key={item.ar}
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        const prompt = ar ? item.ar : item.en;
                        setAiPrompt(prompt);
                        void askAssistant(prompt);
                      }}
                    >
                      {ar ? item.ar : item.en}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={!aiPrompt.trim() || Boolean(busy)}
                  onClick={() => void askAssistant(aiPrompt)}
                >
                  {busy === 'ai'
                    ? ar
                      ? 'جارٍ فهم الطلب…'
                      : 'Reading the request…'
                    : ar
                      ? 'تطبيق بالذكاء الاصطناعي'
                      : 'Apply with AI'}
                </button>
              </div>

              <p className="property-report-panel__step">{ar ? '4 · شكل الصفحة' : '4 · Page layout'}</p>
              <div className="property-report-panel__orient" role="radiogroup" aria-label={ar ? 'اتجاه الصفحة' : 'Page orientation'}>
                <button
                  type="button"
                  className={orientation === 'landscape' ? 'is-active' : undefined}
                  onClick={() => setOrientation('landscape')}
                >
                  {ar ? 'عرضي · أوضح للأعمدة' : 'Landscape · clearer columns'}
                </button>
                <button
                  type="button"
                  className={orientation === 'portrait' ? 'is-active' : undefined}
                  onClick={() => setOrientation('portrait')}
                >
                  {ar ? 'طولي · للقوائم القصيرة' : 'Portrait · shorter lists'}
                </button>
              </div>
            </aside>

            <div className="property-report-panel__stage">
              <p className="property-report-panel__step">{ar ? '5 · معاينة التقرير' : '5 · Report preview'}</p>
              <article className="property-report-letterhead">
                <div className="property-report-letterhead__top">
                  <div>
                    <p className="property-report-letterhead__scope">{subtitle}</p>
                    <p className="property-report-letterhead__note">
                      {ar
                        ? 'الشعار الرسمي يظهر على نسخة الطباعة وملف PDF.'
                        : 'The official logo appears on the printed copy and PDF.'}
                    </p>
                  </div>
                  <dl>
                    <div>
                      <dt>{ar ? 'التاريخ' : 'Date'}</dt>
                      <dd>{issuedLabel}</dd>
                    </div>
                    <div>
                      <dt>{ar ? 'طُبع بواسطة' : 'Printed by'}</dt>
                      <dd>{printerLabel}</dd>
                    </div>
                  </dl>
                </div>
                <div className="property-report-kpis">
                  <div>
                    <span>{ar ? 'المباني' : 'Buildings'}</span>
                    <strong>{kpis.buildings}</strong>
                  </div>
                  <div>
                    <span>{ar ? 'الوحدات' : 'Units'}</span>
                    <strong>{kpis.units}</strong>
                  </div>
                  <div>
                    <span>{ar ? 'مؤجر' : 'Rented'}</span>
                    <strong className="kpi-rented">{kpis.rented}</strong>
                  </div>
                  <div>
                    <span>{ar ? 'شاغر' : 'Vacant'}</span>
                    <strong className="kpi-vacant">{kpis.vacant}</strong>
                  </div>
                </div>
              </article>

              {aiInsight ? (
                <p className="property-report-panel__insight" role="status">
                  {aiInsight}
                  {aiEngine ? (
                    <span>
                      {aiEngine === 'ai'
                        ? ar
                          ? ' · بالذكاء الاصطناعي'
                          : ' · by AI'
                        : ar
                          ? ' · بمطابقة ذكية'
                          : ' · smart match'}
                    </span>
                  ) : null}
                </p>
              ) : null}

              <div className="property-report-panel__preview">
                <table>
                  <thead>
                    <tr>
                      <th>{ar ? 'م' : '#'}</th>
                      <th>{ar ? 'المبنى / الوحدة' : 'Building / unit'}</th>
                      <th>{ar ? 'المالك' : 'Owner'}</th>
                      <th>{ar ? 'الحالة' : 'Status'}</th>
                      <th>{ar ? 'النشاط' : 'Activity'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length ? (
                      lines.slice(0, 14).map((line, index) => (
                        <tr
                          key={`${line.serial}-${index}`}
                          className={`${line.level === 'unit' ? 'is-unit' : 'is-building'} ${index % 2 === 0 ? 'is-light' : 'is-dark'}`}
                        >
                          <td className="is-num">{index + 1}</td>
                          <td>
                            {line.level === 'unit' ? '↳ ' : ''}
                            {line.name}
                          </td>
                          <td>{line.owner}</td>
                          <td className={propertyReportTone(line.status) ? `tone-${propertyReportTone(line.status)}` : undefined}>
                            {line.status}
                          </td>
                          <td className={propertyReportTone(line.activity) ? `tone-${propertyReportTone(line.activity)}` : undefined}>
                            {line.activity}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5}>{ar ? 'لا توجد نتائج لهذا النطاق.' : 'No rows for this scope.'}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {lines.length > 14 ? (
                  <p className="muted">
                    {ar
                      ? `المعاينة تعرض 14 سطراً من ${lines.length}. الملف الكامل يتضمن كل السجلات.`
                      : `Preview shows 14 of ${lines.length} rows. The file includes every record.`}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          {error ? (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          ) : null}
          {done ? (
            <p className="notice notice--success" role="status">
              {done}
            </p>
          ) : null}

          <div className="property-report-panel__actions">
            <button
              type="button"
              className="property-report-action property-report-action--primary"
              disabled={!lines.length || Boolean(busy)}
              onClick={() => printReport()}
            >
              <strong>{busy === 'print' ? (ar ? 'جارٍ فتح الطباعة…' : 'Opening print…') : ar ? 'طباعة التقرير' : 'Print report'}</strong>
              <span>{ar ? 'نسخة ورقية بالشعار والتاريخ' : 'Paper copy with logo and date'}</span>
            </button>
            <button
              type="button"
              className="property-report-action"
              disabled={!lines.length || Boolean(busy)}
              onClick={() => void download('pdf')}
            >
              <strong>{busy === 'pdf' ? (ar ? 'جارٍ تجهيز PDF…' : 'Preparing PDF…') : ar ? 'تنزيل PDF' : 'Download PDF'}</strong>
              <span>{ar ? 'ملف رسمي للأرشفة والمشاركة' : 'Official file to archive or share'}</span>
            </button>
            <button
              type="button"
              className="property-report-action"
              disabled={!lines.length || Boolean(busy)}
              onClick={() => void download('xlsx')}
            >
              <strong>{busy === 'xlsx' ? (ar ? 'جارٍ تجهيز Excel…' : 'Preparing Excel…') : ar ? 'تنزيل Excel' : 'Download Excel'}</strong>
              <span>{ar ? 'جدول كامل للتعديل والفرز' : 'Full sheet to edit and sort'}</span>
            </button>
          </div>
        </section>
      </div>
    </ModalPortal>
  );
}
