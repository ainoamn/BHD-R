'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from '@/i18n/navigation';
import { browserNextMutation } from '@/lib/api';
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
            titleAr: String(data.get('titleAr') ?? ''),
            cityAr: String(data.get('cityAr') ?? ''),
            descriptionAr: String(data.get('descriptionAr') ?? ''),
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
      setError(ar ? 'تعذر حفظ المشروع.' : 'Could not save the project.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="marketplace-workspace__panel marketplace-workspace__form" onSubmit={onSubmit}>
      <h2>{ar ? 'إضافة مشروع' : 'Add project'}</h2>
      <div className="marketplace-workspace__form-grid">
        <label>
          {ar ? 'اسم المشروع' : 'Project name'}
          <input name="titleAr" required minLength={3} />
        </label>
        <label>
          {ar ? 'المدينة' : 'City'}
          <input name="cityAr" required />
        </label>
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
        <label className="marketplace-workspace__wide">
          {ar ? 'الوصف' : 'Description'}
          <textarea name="descriptionAr" rows={4} />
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
          {ar ? 'مساحة الوحدة' : 'Unit area'}
          <input name="unitArea" type="number" min={0} />
        </label>
      </div>
      {error ? <p className="marketplace-workspace__meta">{error}</p> : null}
      <button className="button button--primary" type="submit" disabled={busy}>
        {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ar ? 'حفظ المشروع' : 'Save project'}
      </button>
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
  const [status, setStatus] = useState<ProjectStatus>(project.status);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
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
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="marketplace-workspace__panel marketplace-workspace__form" onSubmit={save}>
      <h2>{ar ? 'إدارة المشروع' : 'Manage project'}</h2>
      <div className="marketplace-workspace__form-grid">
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
          <input name="unitTypeAr" />
        </label>
        <label>
          {ar ? 'سعر الوحدة' : 'Unit price'}
          <input name="unitPriceOmr" type="number" min={0} />
        </label>
        <label>
          {ar ? 'مساحة الوحدة' : 'Unit area'}
          <input name="unitArea" type="number" min={0} />
        </label>
      </div>
      <button className="button button--primary" type="submit" disabled={busy}>
        {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ar ? 'حفظ التعديل' : 'Save changes'}
      </button>
    </form>
  );
}
