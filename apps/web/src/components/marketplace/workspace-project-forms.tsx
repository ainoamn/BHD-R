'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from '@/i18n/navigation';
import { browserNextMutation } from '@/lib/api';
import { BilingualFields } from '@/components/marketplace/bilingual-fields';
import type { DevelopmentProject, ProjectStatus } from '@/lib/development-projects-catalogue';

export function WorkspaceProjectCreateForm({
  locale,
  portal,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState({ ar: '', en: '' });
  const [city, setCity] = useState({ ar: '', en: '' });
  const [description, setDescription] = useState({ ar: '', en: '' });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const result = await browserNextMutation<{ project: { id: string } }>(
        '/api/owner/marketplace/projects',
        {
          method: 'POST',
          body: JSON.stringify({
            titleAr: title.ar,
            titleEn: title.en,
            cityAr: city.ar,
            cityEn: city.en,
            descriptionAr: description.ar,
            descriptionEn: description.en,
            status: String(data.get('status') ?? 'planned'),
            deliveryDate: String(data.get('deliveryDate') ?? ''),
            unitTypeAr: String(data.get('unitTypeAr') ?? ''),
            unitPriceOmr: Number(data.get('unitPriceOmr') ?? 0),
            unitArea: Number(data.get('unitArea') ?? 0),
          }),
        },
      );
      router.push(`/${portal}/projects/${result.project.id}`);
      router.refresh();
    } catch {
      setError(ar ? 'تعذر حفظ المشروع. راجع الاسم والمدينة وتاريخ التسليم.' : 'Could not save the project.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pmh-card marketplace-desk__form" onSubmit={onSubmit}>
      <header className="pmh-card__head">
        <h2>{ar ? 'بيانات المشروع' : 'Project details'}</h2>
      </header>
      <p className="marketplace-desk__hint">
        {ar
          ? 'المالك يعرض المشروع، والعميل يطّلع عليه في دليل التطوير. الصياغة والترجمة الفورية تجهّزان النسختين.'
          : 'The owner publishes the project and the client reviews it in the development directory. AI drafting and instant translation prepare both languages.'}
      </p>
      <BilingualFields
        locale={locale}
        kind="project"
        title={title}
        location={city}
        description={description}
        facts={`${title.ar || title.en} ${city.ar || city.en}`.trim()}
        onTitle={setTitle}
        onLocation={setCity}
        onDescription={setDescription}
        titleLabelAr={ar ? 'اسم المشروع' : 'Arabic project name'}
        titleLabelEn={ar ? 'الاسم بالإنجليزية' : 'English project name'}
        locationLabelAr={ar ? 'المدينة بالعربية' : 'Arabic city'}
        locationLabelEn={ar ? 'المدينة بالإنجليزية' : 'English city'}
      />
      <div className="marketplace-desk__form-grid">
        <label>
          {ar ? 'الحالة' : 'Status'}
          <select name="status" defaultValue="planned">
            <option value="planned">{ar ? 'مخطط' : 'Planned'}</option>
            <option value="selling">{ar ? 'للبيع' : 'Selling'}</option>
            <option value="delivered">{ar ? 'مُسلَّم' : 'Delivered'}</option>
          </select>
        </label>
        <label>
          {ar ? 'تاريخ التسليم' : 'Delivery date'}
          <input name="deliveryDate" type="date" required />
        </label>
        <label>
          {ar ? 'وحدة أولى (اختياري)' : 'First unit (optional)'}
          <input name="unitTypeAr" placeholder={ar ? 'شقة غرفتين' : '2-bed apartment'} />
        </label>
        <label>
          {ar ? 'سعر الوحدة' : 'Unit price'}
          <input name="unitPriceOmr" type="number" min={0} />
        </label>
        <label>
          {ar ? 'مساحة الوحدة م²' : 'Unit area m²'}
          <input name="unitArea" type="number" min={0} />
        </label>
      </div>
      {error ? <p className="marketplace-desk__error">{error}</p> : null}
      <div className="marketplace-desk__actions">
        <button className="button button--primary" type="submit" disabled={busy}>
          {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ar ? 'حفظ المشروع' : 'Save project'}
        </button>
      </div>
    </form>
  );
}

export function WorkspaceProjectManageForm({
  locale,
  project,
}: {
  locale: 'ar' | 'en';
  project: DevelopmentProject;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<ProjectStatus>(project.status);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await browserNextMutation(`/api/owner/marketplace/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          unitTypeAr: String(data.get('unitTypeAr') ?? ''),
          unitPriceOmr: Number(data.get('unitPriceOmr') ?? 0),
          unitArea: Number(data.get('unitArea') ?? 0),
        }),
      });
      router.refresh();
    } catch {
      setError(ar ? 'تعذر حفظ التعديل.' : 'Could not save the changes.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pmh-card marketplace-desk__form" onSubmit={save}>
      <header className="pmh-card__head">
        <h2>{ar ? 'إدارة المشروع' : 'Manage project'}</h2>
      </header>
      <div className="marketplace-desk__form-grid">
        <label>
          {ar ? 'الحالة' : 'Status'}
          <select value={status} onChange={(event) => setStatus(event.target.value as ProjectStatus)}>
            <option value="planned">{ar ? 'مخطط' : 'Planned'}</option>
            <option value="selling">{ar ? 'للبيع' : 'Selling'}</option>
            <option value="delivered">{ar ? 'مُسلَّم' : 'Delivered'}</option>
          </select>
        </label>
        <label>
          {ar ? 'إضافة وحدة' : 'Add unit'}
          <input name="unitTypeAr" placeholder={ar ? 'نوع الوحدة' : 'Unit type'} />
        </label>
        <label>
          {ar ? 'سعر الوحدة' : 'Unit price'}
          <input name="unitPriceOmr" type="number" min={0} />
        </label>
        <label>
          {ar ? 'مساحة الوحدة م²' : 'Unit area m²'}
          <input name="unitArea" type="number" min={0} />
        </label>
      </div>
      {error ? <p className="marketplace-desk__error">{error}</p> : null}
      <div className="marketplace-desk__actions">
        <button className="button button--primary" type="submit" disabled={busy}>
          {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ar ? 'حفظ التعديل' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
