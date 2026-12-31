'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '@/i18n/navigation';
import { SoftPortalLink } from '@/components/soft-portal-link';
import {
  BILINGUAL_DESCRIPTION_MAX,
  BilingualDescription,
  RequestDescriptionTranslation,
  translateDescription,
} from '@/components/request-description-translation';
import { joinNoteTranslation, type NoteLang } from '@/lib/note-translation';
import { uploadRequestMedia } from '@/components/request-media';
import { compressPhoto } from '@/components/stays/stay-handover-form';
import { ApiError, browserNextMutation, fetchBrowserCsrfToken } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { HANDOVER_PHOTO_MAX } from '@/lib/stay-handover';
import { NOTE_TRANSLATE_MAX } from '@/lib/note-translation';
import { arrearsLabel, type ArrearsCategory } from '@/lib/tenant-ledger';
import type { DebtWarningItem } from '@/lib/tenant-debt-warning';
import { TenantDebtAlert } from '@/components/tenant-debt-alert';
import {
  LeaseCancelLetter,
  type LeaseCancelLetterPreview,
} from '@/components/lease-cancel-letter';
import '@/app/tenant-request-details.css';
import {
  identityPhotosReady,
  LeaseCancelIdentity,
  type IdentityPhoto,
} from '@/components/lease-cancel-identity';
import {
  leaseCancelArrearsNotice,
  leaseTermEnded,
  overdueCancelArrears,
} from '@/lib/lease-cancel-arrears';
import {
  GUIDE_CATEGORIES,
  REQUEST_PDF_MAX_BYTES,
  attachmentRequired,
  chequeStatusLabel,
  cleanSpecifics,
  guideCategoryLabel,
  guideFieldValue,
  guideFields,
  guidePriorityLabel,
  isPaymentProof,
  validGuideDate,
  type TenantChequeOption,
  type TenantPropertyOption,
} from '@/lib/tenant-request-guide';
import {
  EMERGENCY_SCOPES,
  REQUEST_VIDEO_MAX_BYTES,
  TENANT_REQUEST_PHOTOS_MAX,
  OPEN_TENANT_REQUEST,
  chequeActionsFor,
  emergencyScopeLabel,
  isTenantReport,
  requestAllowedForStay,
  requestNeedsCheque,
  requestNeedsDate,
  tenantRequestErrorText,
  tenantRequestTypeHint,
  tenantRequestTypeLabel,
  type EmergencyScope,
  type TenantRequestType,
} from '@/lib/tenant-requests-shared';

export type RequestCheque = {
  id: string;
  number: string;
  dueOn: string;
  amountMinor: string;
};

export type RequestLease = {
  id: string;
  label: string;
  currency: string;
  cheques: RequestCheque[];
  /** Ordinary maintenance waits until these arrears are settled (the landlord's rule). */
  maintenanceBlocked: boolean;
  arrearsMinor: string;
  arrears: Array<{ category: ArrearsCategory; amountMinor: string }>;
  debtWarnings?: DebtWarningItem[];
  /** allow: tenant may file cancellation after acknowledging arrears; block: must settle first. */
  leaseCancelWithArrears?: 'allow' | 'block';
  startsOn?: string;
  endsOn?: string;
  status?: string;
  /** Active daily stay contract — hide long-term cheque / renew options. */
  fromStay?: boolean;
};

type Photo = { data: string; takenAt: string; source: 'camera' | 'device' };
type MaintenanceItem = { description: string; photos: Photo[] };
const EMPTY_MAINTENANCE: MaintenanceItem = { description: '', photos: [] };
type Pdf = { name: string; data: string };
type Priority = 'low' | 'normal' | 'high' | 'urgent';
type Step =
  | 'property'
  | 'type'
  | 'cheque'
  | 'category'
  | 'specific'
  | 'priority'
  | 'title'
  | 'details'
  | 'attachments'
  | 'undertaking'
  | 'identity';

const GROUPS: Array<{
  type: TenantRequestType;
  icon: string;
  ar: string;
  en: string;
}> = [
  {
    type: 'maintenance',
    icon: '🔧',
    ar: 'سباكة، كهرباء، نجارة وغيرها',
    en: 'Plumbing, electricity, carpentry and more',
  },
  {
    type: 'cheque_postpone',
    icon: '🏦',
    ar: 'تأجيل، تقديم، دفع أو إجراء آخر',
    en: 'Postpone, advance, pay or another action',
  },
  { type: 'lease_renew', icon: '🔄', ar: 'تمديد مدة الإيجار', en: 'Extend your lease' },
  { type: 'contract_amend', icon: '📝', ar: 'تعديل أحد شروط العقد', en: 'Change a contract term' },
  {
    type: 'payment_arrangement',
    icon: '💳',
    ar: 'تقسيط أو ترتيب أو إثبات دفعة',
    en: 'Instalments, arrangements or payment reports',
  },
  {
    type: 'lease_cancel',
    icon: '🚪',
    ar: 'إنهاء العقد وتسليم العقار',
    en: 'End the lease and hand over',
  },
  {
    type: 'report_property',
    icon: '🏢',
    ar: 'مشكلة أو ملاحظة في العقار',
    en: 'An issue or observation at the property',
  },
  {
    type: 'report_staff',
    icon: '👤',
    ar: 'بلاغ سري إلى إدارة الشركة',
    en: 'Confidential report to management',
  },
  {
    type: 'other',
    icon: '✉️',
    ar: 'مفاتيح، مستندات، أذونات وغيرها',
    en: 'Keys, documents, permissions and more',
  },
];

function todayMuscat(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
}

function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function localized(
  arValue: string | null | undefined,
  enValue: string | null | undefined,
  ar: boolean,
) {
  return (ar ? arValue || enValue : enValue || arValue) || '';
}

async function loadOptions(
  cheques: boolean,
  signal: AbortSignal,
): Promise<{ properties: TenantPropertyOption[]; cheques: TenantChequeOption[] }> {
  const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
  const response = await fetch(`/api/tenant/requests/options${cheques ? '?cheques=1' : ''}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: tabBoundAuthHeaders({ accept: 'application/json' }),
    signal,
  });
  if (!response.ok) throw new Error('request_failed');
  return (await response.json()) as {
    properties: TenantPropertyOption[];
    cheques: TenantChequeOption[];
  };
}

function RequestAttachments({
  ar,
  photos,
  onPhotos,
  video,
  onVideo,
  pdf,
  onPdf,
  required,
  proof,
  reading,
  onReading,
  extraOnly = false,
}: {
  extraOnly?: boolean;
  ar: boolean;
  photos: Photo[];
  onPhotos: (photos: Photo[]) => void;
  video: File | null;
  onVideo: (video: File | null) => void;
  pdf: Pdf | null;
  onPdf: (pdf: Pdf | null) => void;
  required: boolean;
  proof: boolean;
  reading: boolean;
  onReading: (reading: boolean) => void;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const deviceRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const full = photos.length >= TENANT_REQUEST_PHOTOS_MAX;

  async function add(files: FileList | null, source: Photo['source']) {
    const all = [...(files ?? [])];
    const picked = all.filter((file) => file.type.startsWith('image/'));
    const room = TENANT_REQUEST_PHOTOS_MAX - photos.length;
    if (!all.length) return;
    setError(null);
    if (!picked.length) {
      setError(ar ? 'اختر ملف صورة.' : 'Choose an image file.');
      return;
    }
    if (room <= 0) return;
    onReading(true);
    const added: Photo[] = [];
    let failed = false;
    try {
      for (const file of picked.slice(0, room)) {
        try {
          added.push({
            data: await compressPhoto(file, HANDOVER_PHOTO_MAX),
            takenAt: new Date(source === 'camera' ? Date.now() : file.lastModified).toISOString(),
            source,
          });
        } catch {
          failed = true;
        }
      }
      if (added.length) onPhotos([...photos, ...added].slice(0, TENANT_REQUEST_PHOTOS_MAX));
      if (failed || picked.length !== all.length) {
        setError(ar ? 'تعذّرت قراءة إحدى الصور.' : 'A photo could not be read.');
      } else if (picked.length > room) {
        setError(
          ar
            ? `يمكنك إرفاق ${TENANT_REQUEST_PHOTOS_MAX} صور كحد أقصى.`
            : `You can attach up to ${TENANT_REQUEST_PHOTOS_MAX} photos.`,
        );
      }
    } finally {
      onReading(false);
    }
  }

  async function addPdf(file: File | null) {
    if (!file) return;
    setError(null);
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError(ar ? 'اختر ملف PDF.' : 'Choose a PDF file.');
      return;
    }
    if (!file.size || file.size > REQUEST_PDF_MAX_BYTES) {
      setError(
        ar
          ? 'اختر ملف PDF لا يتجاوز حجمه 1.5 ميغابايت.'
          : 'Choose a PDF file no larger than 1.5 MB.',
      );
      return;
    }
    onReading(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          const comma = result.indexOf(',');
          if (comma < 0) reject(new Error('read_failed'));
          else resolve(`data:application/pdf;base64,${result.slice(comma + 1)}`);
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      onPdf({ name: file.name.slice(0, 255), data });
    } catch {
      setError(ar ? 'تعذّرت قراءة الملف.' : 'The file could not be read.');
    } finally {
      onReading(false);
    }
  }

  return (
    <div className="tenant-wizard__attachments">
      <p className="tenant-wizard__intro">
        {extraOnly
          ? ar
            ? 'يمكنك إضافة ملف PDF أو مقطع فيديو اختياري.'
            : 'You can add an optional PDF or video.'
          : proof
            ? ar
              ? 'إرفاق إثبات الدفع إجباري: صورة أو ملف PDF لإيصال الدفع أو التحويل.'
              : 'Proof of payment is required: attach a photo or PDF of the receipt or transfer.'
            : required
              ? ar
                ? 'أرفق صورة أو مقطع فيديو أو ملف PDF واحداً على الأقل يوضح المشكلة.'
                : 'Attach at least one photo, video or PDF showing the problem.'
              : ar
                ? 'يمكنك إرفاق صور أو مستندات تدعم طلبك، أو إرسال الطلب دون مرفقات.'
                : 'You can attach supporting photos or documents, or send the request without attachments.'}
      </p>
      <div className="tenant-wizard__upload">
        {!extraOnly ? (
          <>
            <button
              type="button"
              className="button button--quiet"
              disabled={reading || full}
              onClick={() => cameraRef.current?.click()}
            >
              📷 {ar ? 'تصوير' : 'Take photo'}
            </button>
            <button
              type="button"
              className="button button--quiet"
              disabled={reading || full}
              onClick={() => deviceRef.current?.click()}
            >
              🖼️ {ar ? 'صور من الجهاز' : 'Photos from device'}
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="button button--quiet"
          disabled={reading}
          onClick={() => pdfRef.current?.click()}
        >
          📄 {pdf ? (ar ? 'تغيير ملف PDF' : 'Change PDF') : ar ? 'ملف PDF' : 'PDF file'}
        </button>
        {!proof ? (
          <button
            type="button"
            className="button button--quiet"
            disabled={reading}
            onClick={() => videoRef.current?.click()}
          >
            🎬 {video ? (ar ? 'تغيير الفيديو' : 'Change video') : ar ? 'مقطع فيديو' : 'Video clip'}
          </button>
        ) : null}
      </div>
      <small className="muted">
        {extraOnly
          ? ar
            ? 'ملف PDF حتى 1.5 ميغابايت، وفيديو حتى 4 ميغابايت.'
            : 'One PDF up to 1.5 MB and a video up to 4 MB.'
          : ar
            ? `حتى ${TENANT_REQUEST_PHOTOS_MAX} صور، وملف PDF حتى 1.5 ميغابايت${proof ? '' : '، وفيديو حتى 4 ميغابايت'}.`
            : `Up to ${TENANT_REQUEST_PHOTOS_MAX} photos and one PDF up to 1.5 MB${proof ? '' : ', and a video up to 4 MB'}.`}
      </small>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(event) => {
          void add(event.target.files, 'camera');
          event.target.value = '';
        }}
      />
      <input
        ref={deviceRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={ar ? 'صور من الجهاز' : 'Photos from device'}
        onChange={(event) => {
          void add(event.target.files, 'device');
          event.target.value = '';
        }}
      />
      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        aria-label="PDF"
        onChange={(event) => {
          void addPdf(event.target.files?.[0] ?? null);
          event.target.value = '';
        }}
      />
      <input
        ref={videoRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          event.target.value = '';
          if (!file) return;
          if (file.size > REQUEST_VIDEO_MAX_BYTES) {
            setError(
              ar
                ? 'الفيديو أكبر من 4 ميغابايت؛ صوّر مقطعاً أقصر (نحو 15 ثانية) أو بدقة أقل.'
                : 'The video is over 4 MB; record a shorter clip (about 15 seconds) or at a lower quality.',
            );
            return;
          }
          if (!file.size) {
            setError(ar ? 'الملف فارغ.' : 'The file is empty.');
            return;
          }
          setError(null);
          onVideo(file);
        }}
      />
      {pdf ? (
        <p className="tenant-request-form__video">
          📄 <bdi>{pdf.name}</bdi>{' '}
          <button type="button" className="file-link-button" onClick={() => onPdf(null)}>
            {ar ? 'إزالة' : 'Remove'}
          </button>
        </p>
      ) : null}
      {video && !proof ? (
        <p className="tenant-request-form__video">
          🎬 <bdi>{video.name}</bdi> · {(video.size / 1_000_000).toFixed(1)} MB{' '}
          <button type="button" className="file-link-button" onClick={() => onVideo(null)}>
            {ar ? 'إزالة' : 'Remove'}
          </button>
        </p>
      ) : null}
      {photos.length ? (
        <div className="handover-shots tenant-wizard__photos">
          {photos.map((photo, index) => (
            <figure key={photo.takenAt + index} className="handover-shots__item">
              <img src={photo.data} alt={ar ? `مرفق ${index + 1}` : `Attachment ${index + 1}`} />
              <button
                type="button"
                className="file-link-button"
                disabled={reading}
                onClick={() => onPhotos(photos.filter((_, at) => at !== index))}
              >
                {ar ? 'إزالة' : 'Remove'}
              </button>
            </figure>
          ))}
        </div>
      ) : null}
      {reading ? (
        <small className="muted" role="status">
          {ar ? 'جارٍ تجهيز المرفقات…' : 'Preparing attachments…'}
        </small>
      ) : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function MaintenancePhotos({
  ar,
  label,
  photos,
  onChange,
  reading,
  onReading,
  disabled,
}: {
  ar: boolean;
  label: string;
  photos: Photo[];
  onChange: (photos: Photo[]) => void;
  reading: boolean;
  onReading: (reading: boolean) => void;
  disabled: boolean;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const deviceRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const full = photos.length >= TENANT_REQUEST_PHOTOS_MAX;

  async function add(files: FileList | null, source: Photo['source']) {
    const picked = [...(files ?? [])];
    if (!picked.length) return;
    setError(null);
    onReading(true);
    const added: Photo[] = [];
    let failed = false;
    const room = TENANT_REQUEST_PHOTOS_MAX - photos.length;
    try {
      for (const file of picked.slice(0, room)) {
        try {
          if (!file.type.startsWith('image/')) throw new Error('not_image');
          added.push({
            data: await compressPhoto(file, HANDOVER_PHOTO_MAX),
            takenAt: new Date(source === 'camera' ? Date.now() : file.lastModified).toISOString(),
            source,
          });
        } catch {
          failed = true;
        }
      }
      if (added.length) onChange([...photos, ...added]);
      if (failed) {
        setError(
          ar
            ? 'تعذّرت قراءة إحدى الصور. اختر ملف صورة.'
            : 'A photo could not be read. Choose an image file.',
        );
      } else if (picked.length > room) {
        setError(
          ar
            ? `يمكنك إرفاق ${TENANT_REQUEST_PHOTOS_MAX} صور كحد أقصى لكل نوع صيانة.`
            : `You can attach up to ${TENANT_REQUEST_PHOTOS_MAX} photos for each maintenance type.`,
        );
      }
    } finally {
      onReading(false);
    }
  }

  return (
    <div className="tenant-wizard__attachments">
      <strong className="tenant-wizard__label">
        {ar ? `صور ${label} (صورة واحدة على الأقل)` : `${label} photos (at least one)`}
      </strong>
      <div className="tenant-wizard__upload">
        <button
          type="button"
          className="button button--quiet"
          disabled={disabled || reading || full}
          onClick={() => cameraRef.current?.click()}
        >
          📷 {ar ? 'تصوير' : 'Take photo'}
        </button>
        <button
          type="button"
          className="button button--quiet"
          disabled={disabled || reading || full}
          onClick={() => deviceRef.current?.click()}
        >
          🖼️ {ar ? 'صور من الجهاز' : 'Photos from device'}
        </button>
      </div>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        aria-label={ar ? `تصوير ${label}` : `Take photo of ${label}`}
        onChange={(event) => {
          void add(event.target.files, 'camera');
          event.target.value = '';
        }}
      />
      <input
        ref={deviceRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={ar ? `صور ${label} من الجهاز` : `${label} photos from device`}
        onChange={(event) => {
          void add(event.target.files, 'device');
          event.target.value = '';
        }}
      />
      {photos.length ? (
        <div className="handover-shots tenant-wizard__photos">
          {photos.map((photo, index) => (
            <figure key={photo.takenAt + index} className="handover-shots__item">
              <img src={photo.data} alt={`${label} ${index + 1}`} />
              <button
                type="button"
                className="file-link-button"
                disabled={disabled || reading}
                onClick={() => onChange(photos.filter((_, at) => at !== index))}
              >
                {ar ? 'إزالة' : 'Remove'}
              </button>
            </figure>
          ))}
        </div>
      ) : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** What the tenant owes on the lease, shown before ordinary maintenance can be requested. */
function formatLeaseDay(value: string, ar: boolean): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(ar ? 'ar-OM' : 'en-GB', { dateStyle: 'long' }).format(date);
}

function LeaseCancelArrearsNotice({
  items,
  locale,
  rule,
  acknowledged,
  onAcknowledge,
}: {
  items: DebtWarningItem[];
  locale: 'ar' | 'en';
  rule: 'allow' | 'block';
  acknowledged: boolean;
  onAcknowledge: (value: boolean) => void;
}) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
  const notice = leaseCancelArrearsNotice(items, locale, rule, today);
  const ar = locale === 'ar';
  return (
    <div className="tenant-request-form__arrears" role="note">
      <strong>{notice.title}</strong>
      {notice.paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      {rule === 'allow' ? (
        <label className="tenant-request-form__check">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => onAcknowledge(event.target.checked)}
          />
          <span>
            {ar
              ? 'أقر بأنني اطلعت على هذا التنبيه، وأوافق على المضي في تقديم الطلب مع علمي بأن المالك غير ملزم بقبوله قبل تصفية المتأخرات.'
              : 'I have read this notice and agree to continue, knowing the landlord is not obliged to accept the request before the arrears are settled.'}
          </span>
        </label>
      ) : (
        <p>
          {ar
            ? 'سدّد المتأخرات أولاً، ثم يمكنك تقديم طلب الإلغاء.'
            : 'Settle the arrears first, then you may submit the cancellation request.'}
        </p>
      )}
    </div>
  );
}

function ArrearsGate({
  ar,
  locale,
  lease,
}: {
  ar: boolean;
  locale: 'ar' | 'en';
  lease: RequestLease;
}) {
  const money = (minor: string) => formatMoney(minor, lease.currency, locale);
  return (
    <div className="tenant-request-form__arrears" role="note">
      <strong>
        {ar
          ? `عليك مبالغ متأخرة بقيمة ${money(lease.arrearsMinor)} — يجب تسويتها أولاً`
          : `You owe ${money(lease.arrearsMinor)} in arrears — settle them first`}
      </strong>
      <ul>
        {lease.arrears.map((item) => (
          <li key={item.category}>
            <span>{arrearsLabel(item.category, ar)}</span>
            <b>{money(item.amountMinor)}</b>
          </li>
        ))}
      </ul>
      <p>
        {ar
          ? 'حسب سياسة إدارة العقار تُفتح لك طلبات الصيانة العادية بعد تسوية هذه المبالغ. إن كانت المشكلة تخص سلامة المبنى أو القاطنين فاختر «عاجلة» وحدّد حالة الطوارئ، وستتحقق الإدارة من صحتها.'
          : 'Under the property management’s rule, ordinary maintenance opens once these are settled. If the problem concerns the building’s or occupants’ safety, choose “Urgent” and specify the emergency; management will verify it.'}
      </p>
      <Link className="button button--quiet button--tiny" href="/tenant/invoices">
        {ar ? 'عرض كشف الحساب والمتأخرات' : 'View statement and arrears'}
      </Link>
    </div>
  );
}

/** Opens a guided request to the landlord, starting with the property. */
export function TenantRequestLauncher({
  locale,
  leases,
  leaseId,
  type,
  chequeId,
  requests,
  label,
  className = 'button button--quiet button--tiny',
}: {
  locale: 'ar' | 'en';
  leases: RequestLease[];
  leaseId?: string;
  type?: TenantRequestType;
  chequeId?: string;
  requests?: Array<{ id: string; type: string; status: string; leaseId: string | null; reference: string }>;
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!leases.length) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open
        ? createPortal(
            <TenantRequestDialog
              locale={locale}
              leases={leases}
              leaseId={leaseId}
              type={type}
              chequeId={chequeId}
              {...(requests ? { requests } : {})}
              onClose={() => setOpen(false)}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function TenantRequestDialog({
  locale,
  leases,
  leaseId: initialLease,
  type: initialType,
  chequeId: initialCheque,
  requests = [],
  onClose,
}: {
  locale: 'ar' | 'en';
  leases: RequestLease[];
  leaseId?: string | undefined;
  type?: TenantRequestType | undefined;
  chequeId?: string | undefined;
  requests?: Array<{ id: string; type: string; status: string; leaseId: string | null; reference: string }>;
  onClose: () => void;
}) {
  const ar = locale === 'ar';
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const titleId = useId();
  const fieldId = useId();
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>('property');
  const [leaseId, setLeaseId] = useState('');
  const [extraLease, setExtraLease] = useState<RequestLease | null>(null);
  const [type, setType] = useState<TenantRequestType | null>(null);
  const [category, setCategory] = useState('');
  const [maintenanceTypes, setMaintenanceTypes] = useState<string[]>([]);
  const [maintenanceItems, setMaintenanceItems] = useState<Record<string, MaintenanceItem>>({});
  const [sentMaintenance, setSentMaintenance] = useState<
    Record<string, { id: string; reference: string }>
  >({});
  const submissionRef = useRef<{ batch: string; items: Record<string, string> } | null>(null);
  const [specifics, setSpecifics] = useState<Record<string, string>>({});
  const [chequeId, setChequeId] = useState('');
  const [proposedDate, setProposedDate] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority | ''>('');
  const [emergency, setEmergency] = useState<EmergencyScope | ''>('');
  const [staffName, setStaffName] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [translating, setTranslating] = useState(false);
  const translatingRef = useRef(false);
  const [translations, setTranslations] = useState<
    Record<string, { original: string; text: string; target: NoteLang }>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [cancelAck, setCancelAck] = useState(false);
  const [cancelSigned, setCancelSigned] = useState(false);
  const [identityPhotos, setIdentityPhotos] = useState<Array<IdentityPhoto | null>>([
    null,
    null,
    null,
  ]);
  const [cancelPreview, setCancelPreview] = useState<LeaseCancelLetterPreview | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [propertyInfo, setPropertyInfo] = useState<TenantPropertyOption[]>([]);
  const [chequeData, setChequeData] = useState<TenantChequeOption[] | null>(null);
  const [chequeError, setChequeError] = useState(false);
  const [chequeReload, setChequeReload] = useState(0);
  const [chequeSearch, setChequeSearch] = useState('');

  const lease =
    leases.find((item) => item.id === leaseId) ?? (extraLease?.id === leaseId ? extraLease : null);
  const cheque = chequeData?.find((item) => item.id === chequeId) ?? null;
  const isCheque = Boolean(type && requestNeedsCheque(type));
  const isMaintenance = type === 'maintenance';
  const multiMaintenance = isMaintenance && maintenanceTypes.length > 1;
  const partialMaintenance = Object.keys(sentMaintenance).length > 0 && !sent;
  const maintenanceItem = (id: string) => maintenanceItems[id] ?? EMPTY_MAINTENANCE;
  const maintenanceLabel = (id: string) => guideCategoryLabel('maintenance', id, ar) ?? id;
  function updateMaintenance(id: string, patch: Partial<MaintenanceItem>) {
    setMaintenanceItems((current) => ({
      ...current,
      [id]: { ...(current[id] ?? EMPTY_MAINTENANCE), ...patch },
    }));
  }
  const fields = type ? guideFields(type, category) : [];
  const needsDate = Boolean(type && requestNeedsDate(type));
  const hasSpecific =
    Boolean(type) && !isMaintenance && (needsDate || fields.length > 0 || type === 'report_staff');
  const required = type ? attachmentRequired(type, category) : false;
  const proof = type ? isPaymentProof(type, category) : false;
  const activeVideo = proof ? null : video;
  const gated = type === 'maintenance' && Boolean(lease?.maintenanceBlocked) && !emergency;
  const today = todayMuscat();
  const leaseEnded = leaseTermEnded(lease?.endsOn, lease?.status, today);
  const cancelArrears =
    type === 'lease_cancel' && !leaseEnded ? overdueCancelArrears(lease?.debtWarnings ?? []) : [];
  const cancelRule = lease?.leaseCancelWithArrears ?? 'block';
  const cancelBlocked = cancelArrears.length > 0 && cancelRule === 'block';
  const cancelNeedsAck = cancelArrears.length > 0 && cancelRule === 'allow';
  const openCancel = requests.find(
    (item) =>
      item.type === 'lease_cancel' &&
      OPEN_TENANT_REQUEST.has(item.status) &&
      (!lease || item.leaseId === lease.id),
  );
  const report = type ? isTenantReport(type) : false;

  const steps: Step[] = [
    'property',
    'type',
    ...(isCheque ? (['cheque'] as Step[]) : []),
    'category',
    ...(hasSpecific ? (['specific'] as Step[]) : []),
    'priority',
    'details',
    ...(type === 'lease_cancel' ? (['undertaking', 'identity'] as Step[]) : (['attachments'] as Step[])),
  ];
  const index = Math.max(0, steps.indexOf(step));

  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  closeRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (!busyRef.current) closeRef.current();
      }
      if (event.key === 'Tab' && panelRef.current) {
        const items = [
          ...panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]):not([hidden]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]',
          ),
        ].filter((item) => item.offsetParent !== null);
        if (!items.length) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            !items.includes(document.activeElement as HTMLElement))
        ) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    if (step === 'details') {
      // Prepare the security token before the tenant starts writing.
      void fetchBrowserCsrfToken().catch(() => {});
    }
  }, [step]);

  useEffect(() => {
    if (step !== 'undertaking' || type !== 'lease_cancel' || !leaseId) return;
    const controller = new AbortController();
    void fetch(`/api/tenant/requests/cancel-preview?leaseId=${encodeURIComponent(leaseId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: LeaseCancelLetterPreview | null) => {
        if (body?.reference) setCancelPreview(body);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [step, type, leaseId]);

  useEffect(() => {
    panelRef.current?.scrollTo({ top: 0 });
    panelRef.current?.querySelector('.tenant-request-form')?.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [step, sent]);

  useEffect(() => {
    const controller = new AbortController();
    loadOptions(false, controller.signal)
      .then((data) => setPropertyInfo(data.properties))
      .catch(() => {
        // The lease labels supplied by the page remain available.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isCheque) return;
    const controller = new AbortController();
    setChequeError(false);
    setChequeData(null);
    loadOptions(true, controller.signal)
      .then((data) => setChequeData(data.cheques))
      .catch(() => {
        if (!controller.signal.aborted) setChequeError(true);
      });
    return () => controller.abort();
  }, [isCheque, chequeReload]);

  function go(next: Step) {
    setError(null);
    setStep(next);
  }

  function leaseLabel(item: RequestLease): string {
    const info = propertyInfo.find((entry) => entry.leaseId === item.id);
    const property = info ? localized(info.propertyAr, info.propertyEn, ar) : '';
    return property && !item.label.includes(property) ? `${property} · ${item.label}` : item.label;
  }

  function resetRequest() {
    setCategory('');
    setMaintenanceTypes([]);
    setMaintenanceItems({});
    setSpecifics({});
    setProposedDate('');
    setEmergency('');
    setStaffName('');
    setCancelSigned(false);
    setIdentityPhotos([null, null, null]);
    setCancelPreview(null);
  }

  function chooseType(next: TenantRequestType, sameLease = lease) {
    if (sameLease?.fromStay && !requestAllowedForStay(next)) {
      setType(null);
      resetRequest();
      go('type');
      return;
    }
    if (
      next === 'lease_cancel' &&
      requests.some(
        (item) =>
          item.type === 'lease_cancel' &&
          OPEN_TENANT_REQUEST.has(item.status) &&
          (!sameLease || item.leaseId === sameLease.id),
      )
    ) {
      setType(next);
      setError(
        t(
          'لديك طلب إلغاء عقد مفتوح. تابعه من المحادثة بدل تقديم طلب جديد.',
          'You already have an open cancellation request. Follow it in the chat instead of filing another.',
        ),
      );
      go('type');
      return;
    }
    if (
      leaseTermEnded(sameLease?.endsOn, sameLease?.status, today) &&
      next !== 'lease_cancel'
    ) {
      setError(
        t(
          'العقد منتهٍ؛ يمكن تقديم طلب إلغاء العقد فقط.',
          'The lease has ended; only a cancellation request can be sent.',
        ),
      );
      return;
    }
    if (requestNeedsCheque(next)) {
      if (!type || !requestNeedsCheque(type)) {
        resetRequest();
        setType(next);
        setChequeId('');
      }
      go('cheque');
      return;
    }
    if (type !== next) resetRequest();
    setCancelAck(false);
    setType(next);
    setChequeId('');
    go('category');
  }

  function chooseProperty(item: RequestLease) {
    if (item.id !== leaseId) {
      setLeaseId(item.id);
      setChequeId('');
      if (type && requestNeedsCheque(type)) {
        setType('cheque_postpone');
        resetRequest();
      }
    }
    const preset = !leaseId ? initialType : undefined;
    if (preset) {
      if (requestNeedsCheque(preset) && !item.fromStay) {
        setType(preset);
        if (initialCheque && item.id === initialLease) setChequeId(initialCheque);
        go('cheque');
        return;
      }
      chooseType(preset, item);
      return;
    }
    if (type && item.fromStay && !requestAllowedForStay(type)) {
      setType(null);
      resetRequest();
    }
    go('type');
  }

  function chooseCheque(item: TenantChequeOption) {
    if (item.id !== chequeId) {
      setChequeId(item.id);
      setProposedDate('');
      setSpecifics({});
      if (type && requestNeedsCheque(type)) {
        // Contextual actions stay selected only as a highlight; the tenant still chooses.
        setType('cheque_postpone');
      }
    }
    if (item.leaseId !== leaseId) {
      const known = leases.find((entry) => entry.id === item.leaseId);
      if (!known) {
        setExtraLease({
          id: item.leaseId,
          label:
            [
              localized(item.propertyAr, item.propertyEn, ar),
              localized(item.unitAr, item.unitEn, ar),
            ]
              .filter(Boolean)
              .join(' · ') || t('عقار آخر', 'Another property'),
          currency: item.currency,
          cheques: [],
          maintenanceBlocked: false,
          arrearsMinor: '0',
          arrears: [],
        });
      }
      setLeaseId(item.leaseId);
    }
    go('category');
  }

  function toggleMaintenance(id: string) {
    const selected = maintenanceTypes.includes(id)
      ? maintenanceTypes.filter((item) => item !== id)
      : [...maintenanceTypes, id];
    setMaintenanceTypes(selected);
    setCategory(selected[0] ?? '');
    setError(null);
  }

  function chooseCategory(next: string) {
    if (!type) return;
    if (type === 'maintenance') {
      toggleMaintenance(next);
      return;
    }
    if (requestNeedsCheque(type)) {
      const action = next as TenantRequestType;
      if (action !== type) {
        setProposedDate('');
        setSpecifics({});
      }
      setType(action);
      const actionFields = guideFields(action);
      go(requestNeedsDate(action) || actionFields.length ? 'specific' : 'priority');
      return;
    }
    if (next !== category) {
      setCategory(next);
      setSpecifics({});
    }
    const nextFields = guideFields(type, next);
    go(
      requestNeedsDate(type) || nextFields.length || type === 'report_staff'
        ? 'specific'
        : 'priority',
    );
  }

  function validate(current: Step): string | null {
    if (current === 'property') {
      return lease ? null : t('اختر العقار أولاً.', 'Choose a property first.');
    }
    if (!type) return t('اختر نوع الطلب.', 'Choose a request type.');
    if (current === 'type') return null;
    if (current === 'cheque') {
      return cheque ? null : t('اختر الشيك.', 'Choose a cheque.');
    }
    if (current === 'category') {
      if (requestNeedsCheque(type)) {
        return cheque && chequeActionsFor(cheque.status).includes(type)
          ? null
          : t('اختر الإجراء المطلوب.', 'Choose the requested action.');
      }
      return category ? null : t('اختر أحد الخيارات.', 'Choose one of the options.');
    }
    if (current === 'specific') {
      if (needsDate) {
        if (!validGuideDate(proposedDate))
          return t('اختر التاريخ المطلوب.', 'Choose the required date.');
        if (type === 'cheque_postpone' && cheque && proposedDate <= cheque.dueOn) {
          return t(
            'اختر تاريخاً بعد تاريخ استحقاق الشيك.',
            'Choose a date after the cheque’s due date.',
          );
        }
        if (type === 'cheque_advance' && cheque && proposedDate >= cheque.dueOn) {
          return t(
            'اختر تاريخاً قبل تاريخ استحقاق الشيك.',
            'Choose a date before the cheque’s due date.',
          );
        }
      }
      if (type === 'report_staff' && !staffName.trim()) {
        return t('اكتب اسم الموظف أو وصفه.', 'Enter the staff member’s name or description.');
      }
      if (!cleanSpecifics(type, category, specifics, today)) {
        return t(
          'أكمل الحقول المطلوبة وتأكد من صحة التواريخ والأرقام.',
          'Complete the required fields and check the dates and numbers.',
        );
      }
      return null;
    }
    if (current === 'priority') {
      if (!priority) return t('اختر أولوية الطلب.', 'Choose the request priority.');
      if (gated) return tenantRequestErrorText('tenant_request_arrears', ar);
      return null;
    }
    if (current === 'details') {
      if (isMaintenance) {
        for (const id of maintenanceTypes) {
          if (!maintenanceItem(id).description.trim()) {
            return t(
              `اكتب تفاصيل المشكلة لنوع الصيانة: ${maintenanceLabel(id)}.`,
              `Describe the problem for ${maintenanceLabel(id)}.`,
            );
          }
        }
        return null;
      }
      return description.trim() ? null : t('اكتب تفاصيل الطلب.', 'Enter the request details.');
    }
    if (current === 'undertaking') {
      return cancelSigned
        ? null
        : t(
            'اطّلع على الإقرار ووافق عليه بالتوقيع الإلكتروني.',
            'Read the undertaking and agree to it with your electronic signature.',
          );
    }
    if (current === 'identity') {
      return identityPhotosReady(identityPhotos)
        ? null
        : t(
            'صوّر وجه البطاقة وظهرها ثم التقط صورة شخصية.',
            'Photograph the front and back of your ID, then take a selfie.',
          );
    }
    if (current === 'attachments') {
      if (reading)
        return t(
          'انتظر حتى يكتمل تجهيز المرفقات.',
          'Wait for the attachments to finish preparing.',
        );
      if (isMaintenance) {
        for (const id of maintenanceTypes) {
          if (!maintenanceItem(id).photos.length) {
            return t(
              `أرفق صورة واحدة على الأقل لنوع الصيانة: ${maintenanceLabel(id)}.`,
              `Attach at least one photo for ${maintenanceLabel(id)}.`,
            );
          }
        }
        return null;
      }
      if (required && !photos.length && !pdf && !activeVideo) {
        return proof
          ? t('أرفق إثبات الدفع لإرسال الطلب.', 'Attach proof of payment to send the request.')
          : tenantRequestErrorText('tenant_request_attachment_required', ar);
      }
    }
    return null;
  }

  function savedDescription(key: string, value: string): string {
    const original = value.trim();
    const translation = translations[key];
    return translation && translation.original === original
      ? joinNoteTranslation(original, translation.text, translation.target)
      : original;
  }

  async function translateAndContinue(following: Step) {
    if (translatingRef.current) return;
    translatingRef.current = true;
    setTranslating(true);
    setError(null);
    const entries = isMaintenance
      ? maintenanceTypes.map((id) => ({
          key: `maintenance:${id}`,
          original: maintenanceItem(id).description.trim(),
          label: maintenanceLabel(id),
        }))
      : [{ key: 'general', original: description.trim(), label: t('التفاصيل', 'Details') }];
    const result = { ...translations };
    let failed: string | null = null;
    try {
      for (let at = 0; at < entries.length; at += 6) {
        await Promise.all(
          entries.slice(at, at + 6).map(async (entry) => {
            try {
              const previous = result[entry.key];
              const translation =
                previous && previous.original === entry.original
                  ? previous
                  : await translateDescription(entry.original);
              const combined = joinNoteTranslation(
                entry.original,
                translation.text,
                translation.target,
              );
              if (combined.length > BILINGUAL_DESCRIPTION_MAX) {
                failed = t(
                  `الوصف مع ترجمته أطول من الحد المسموح (${entry.label}). اختصر الوصف ثم أعد المحاولة.`,
                  `The description and its translation are too long (${entry.label}). Shorten the description and try again.`,
                );
                return;
              }
              result[entry.key] = {
                original: entry.original,
                text: translation.text,
                target: translation.target,
              };
            } catch {
              failed = t(
                `تعذّرت ترجمة الوصف (${entry.label}). أعد الضغط على «التالي» للمحاولة مرة أخرى.`,
                `The description could not be translated (${entry.label}). Select “Next” again to retry.`,
              );
            }
          }),
        );
        if (failed) break;
      }
      setTranslations(result);
      if (failed) {
        setError(failed);
        return;
      }
      go(following);
    } finally {
      translatingRef.current = false;
      setTranslating(false);
    }
  }

  function next() {
    if (translatingRef.current) return;
    if (cancelBlocked) {
      setError(
        t(
          'لا يمكن تقديم طلب إلغاء العقد قبل تصفية كافة المتأخرات.',
          'A lease cancellation request cannot be filed until all arrears are settled.',
        ),
      );
      return;
    }
    if (cancelNeedsAck && !cancelAck) {
      setError(
        t(
          'يجب الموافقة على التنبيه القانوني قبل متابعة طلب الإلغاء.',
          'Acknowledge the legal notice before continuing the cancellation request.',
        ),
      );
      return;
    }
    const problem = validate(step);
    if (problem) {
      setError(problem);
      return;
    }
    const following = steps[index + 1];
    if (!following) return;
    if (step === 'details') {
      void translateAndContinue(following);
      return;
    }
    go(following);
  }

  function back() {
    if (translatingRef.current) return;
    const previous = steps[index - 1];
    if (previous) go(previous);
  }

  function automaticSubject(): string {
    if (!type) return '';
    const label = (arabic: boolean) => {
      const name = tenantRequestTypeLabel(type, arabic);
      const chosen = isCheque ? null : guideCategoryLabel(type, category, arabic);
      return chosen && chosen !== name ? `${name} — ${chosen}` : name;
    };
    return `${label(true)} | ${label(false)}`.slice(0, 200);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || reading) return;
    if (step !== 'attachments' && step !== 'identity') {
      next();
      return;
    }
    if (!lease || !type) return;
    if (type === 'lease_cancel' && openCancel) {
      setError(
        t(
          'لديك طلب إلغاء عقد مفتوح. تابعه من المحادثة بدل تقديم طلب جديد.',
          'You already have an open cancellation request. Follow it in the chat instead of filing another.',
        ),
      );
      return;
    }
    for (const current of steps) {
      const problem = validate(current);
      if (problem) {
        setStep(current);
        setError(problem);
        if (current === 'attachments' && isMaintenance) {
          const missing = maintenanceTypes.filter((id) => !maintenanceItem(id).photos.length);
          if (missing.length) {
            setError(
              t(
                `يجب إرفاق صورة لكل مشكلة على حدة. لم تُرفق صور لما يلي: ${missing.map(maintenanceLabel).join('، ')}.`,
                `Attach a separate photo for each problem. Missing photos: ${missing.map(maintenanceLabel).join(', ')}.`,
              ),
            );
            const card = panelRef.current?.querySelector<HTMLElement>(
              `[data-maintenance="${missing[0]}"]`,
            );
            card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      if (isMaintenance) {
        if (!submissionRef.current) {
          submissionRef.current = { batch: crypto.randomUUID(), items: {} };
        }
        const submission = submissionRef.current;
        const completed = { ...sentMaintenance };
        let failedVideo = videoFailed;
        for (const id of maintenanceTypes) {
          if (completed[id]) continue;
          const item = maintenanceItem(id);
          const submissionId = (submission.items[id] ??= crypto.randomUUID());
          const itemSubject = `طلب صيانة — ${guideCategoryLabel('maintenance', id, true) ?? id} | Maintenance — ${guideCategoryLabel('maintenance', id, false) ?? id}`.slice(0, 200);
          const payload = {
            guided: true,
            leaseId: lease.id,
            type: 'maintenance',
            subject: itemSubject,
            description: savedDescription(`maintenance:${id}`, item.description),
            priority: priority || 'normal',
            category: id,
            specifics:
              cleanSpecifics(
                'maintenance',
                id,
                { visitTime: specifics.visitTime ?? '' },
                today,
              ) ?? {},
            ...(emergency ? { emergency } : {}),
            photos: item.photos,
            ...(!multiMaintenance && pdf ? { document: pdf } : {}),
            submissionId,
            maintenanceBatch: { id: submission.batch, count: maintenanceTypes.length },
          };
          const json = JSON.stringify(payload);
          try {
            if (new Blob([json]).size > 4_300_000) {
              throw new ApiError(400, 'tenant_request_photos', '');
            }
            const result = await browserNextMutation<{ id: string; reference: string }>(
              '/api/tenant/requests',
              { method: 'POST', body: json, signal: AbortSignal.timeout(120_000) },
            );
            completed[id] = { id: result.id, reference: result.reference };
            setSentMaintenance({ ...completed });
            if (!multiMaintenance && video) {
              failedVideo = !(await uploadRequestMedia(result.id, 'report', video).then(
                () => true,
                () => false,
              ));
              setVideoFailed(failedVideo);
            }
          } catch (caught) {
            const message = tenantRequestErrorText(
              caught instanceof ApiError ? caught.code : null,
              ar,
            );
            setError(
              Object.keys(completed).length
                ? t(
                    `عدد الطلبات المرسلة: ${Object.keys(completed).length} من ${maintenanceTypes.length}. تعذّر إرسال طلب ${maintenanceLabel(id)}: ${message} أعد المحاولة لإرسال الطلبات المتبقية.`,
                    `${Object.keys(completed).length} of ${maintenanceTypes.length} requests were sent. ${maintenanceLabel(id)} could not be sent: ${message} Try again to send the remaining requests.`,
                  )
                : `${maintenanceLabel(id)}: ${message}`,
            );
            if (Object.keys(completed).length) startRefresh(() => router.refresh());
            return;
          }
        }
        setSent(maintenanceTypes.map((id) => completed[id]!.reference).join(ar ? '، ' : ', '));
        startRefresh(() => router.refresh());
        return;
      }
      const payload = {
        guided: true,
        leaseId: lease.id,
        type,
        subject: automaticSubject(),
        description: savedDescription('general', description),
        priority: priority || 'normal',
        ...(!isCheque && category ? { category } : {}),
        specifics: cleanSpecifics(type, category, specifics, today) ?? {},
        ...(isCheque ? { chequeId } : {}),
        ...(needsDate ? { proposedDate } : {}),
        ...(type === 'report_staff' ? { staffName: staffName.trim() } : {}),
        ...(type === 'lease_cancel'
          ? { photos: identityPhotos.filter((photo): photo is IdentityPhoto => Boolean(photo)) }
          : photos.length
            ? { photos }
            : {}),
        ...(pdf && type !== 'lease_cancel' ? { document: pdf } : {}),
        ...(type === 'lease_cancel' && cancelNeedsAck ? { arrearsAcknowledged: true } : {}),
        ...(type === 'lease_cancel' ? { cancelSigned: true } : {}),
        ...(type === 'lease_cancel' && cancelPreview?.reference
          ? { cancelReference: cancelPreview.reference }
          : {}),
      };
      const json = JSON.stringify(payload);
      if (new Blob([json]).size > 4_300_000) {
        setError(
          t(
            'حجم المرفقات كبير؛ أزل بعض الملفات أو استخدم ملفات أصغر.',
            'The attachments are too large; remove some files or use smaller ones.',
          ),
        );
        return;
      }
      const atomicVideo = Boolean(activeVideo && !photos.length && !pdf);
      let body: BodyInit = json;
      if (atomicVideo && activeVideo) {
        const form = new FormData();
        form.append('payload', json);
        form.append('video', activeVideo);
        body = form;
      }
      const result = await browserNextMutation<{ id: string; reference: string }>(
        '/api/tenant/requests',
        { method: 'POST', body, signal: AbortSignal.timeout(120_000) },
      );
      if (activeVideo && !atomicVideo) {
        setVideoFailed(
          !(await uploadRequestMedia(result.id, 'report', activeVideo).then(
            () => true,
            () => false,
          )),
        );
      }
      setSent(result.reference);
      startRefresh(() => router.refresh());
    } catch (caught) {
      setError(tenantRequestErrorText(caught instanceof ApiError ? caught.code : null, ar));
    } finally {
      setBusy(false);
    }
  }

  const headings: Record<Step, string> = {
    property: t('اختر العقار', 'Choose the property'),
    type: t('اختر نوع الطلب', 'Choose the request type'),
    cheque: t('اختر الشيك', 'Choose the cheque'),
    category: isCheque
      ? t('اختر الإجراء المطلوب للشيك', 'Choose the action for this cheque')
      : type && GUIDE_CATEGORIES[type]
        ? ar
          ? GUIDE_CATEGORIES[type]!.title.ar
          : GUIDE_CATEGORIES[type]!.title.en
        : t('اختر التصنيف', 'Choose a category'),
    specific: t('بيانات الطلب', 'Request information'),
    priority: t('اختر أولوية الطلب', 'Choose the priority'),
    title:
      type === 'maintenance'
        ? t('اكتب عنوان المشكلة', 'Write a title for the problem')
        : t('اكتب عنوان الطلب', 'Write a title for the request'),
    details: t('اكتب التفاصيل', 'Write the details'),
    attachments: isMaintenance
      ? t('ملخص الطلب وصور المشكلات', 'Request summary and problem photos')
      : proof
      ? t('أرفق إثبات الدفع', 'Attach proof of payment')
      : required
        ? t('أرفق الملفات وأرسل الطلب', 'Attach files and send')
        : t('المرفقات ومراجعة الطلب', 'Attachments and review'),
    undertaking: t('الإقرار والتوقيع الإلكتروني', 'Undertaking and electronic signature'),
    identity: t('تصوير الهوية والصورة الشخصية', 'ID photos and selfie'),
  };

  const stepLabels: Record<Step, string> = {
    property: t('العقار', 'Property'),
    type: t('نوع الطلب', 'Request'),
    cheque: t('الشيك', 'Cheque'),
    category: isMaintenance ? t('الصيانة', 'Maintenance') : t('التصنيف', 'Category'),
    specific: t('البيانات', 'Information'),
    priority: t('الأولوية', 'Priority'),
    title: t('العنوان', 'Title'),
    details: t('التفاصيل', 'Details'),
    attachments: t('الملخص', 'Summary'),
    undertaking: t('الإقرار', 'Undertaking'),
    identity: t('الهوية', 'Identity'),
  };

  const categoryLabel = isMaintenance
    ? maintenanceTypes.map(maintenanceLabel).join(ar ? '، ' : ', ') || null
    : type
      ? guideCategoryLabel(type, category, ar)
      : null;
  const contextualAction =
    initialType && requestNeedsCheque(initialType) && chequeId === initialCheque
      ? initialType
      : null;

  function renderCheque(item: TenantChequeOption) {
    const selected = item.id === chequeId;
    return (
      <button
        type="button"
        key={item.id}
        className={`tenant-wizard__cheque${selected ? ' is-selected' : ''}`}
        aria-pressed={selected}
        onClick={() => chooseCheque(item)}
      >
        <span>
          <small>{t('رقم الشيك', 'Cheque number')}</small>
          <strong>
            <bdi>{item.number}</bdi>
          </strong>
          {item.bankName ? (
            <small>
              <bdi>{item.bankName}</bdi>
            </small>
          ) : null}
        </span>
        <span>
          <small>{t('المبلغ', 'Amount')}</small>
          <strong>{formatMoney(item.amountMinor, item.currency, locale)}</strong>
        </span>
        <span>
          <small>{t('تاريخ الاستحقاق', 'Due date')}</small>
          <strong dir="ltr">{item.dueOn}</strong>
        </span>
        <span className="tenant-wizard__status">{chequeStatusLabel(item.status, ar)}</span>
      </button>
    );
  }

  const search = chequeSearch.trim().toLowerCase();
  const visibleCheques = (chequeData ?? []).filter(
    (item) =>
      !search ||
      [item.number, item.bankName, item.dueOn, item.propertyAr ?? '', item.propertyEn ?? '']
        .join(' ')
        .toLowerCase()
        .includes(search),
  );
  const ownCheques = visibleCheques.filter((item) => item.leaseId === leaseId);
  const otherCheques = visibleCheques.filter((item) => item.leaseId !== leaseId);

  return (
    <div className="tenant-request-modal tenant-wizard-modal" role="presentation">
      <div
        ref={panelRef}
        className="tenant-request-modal__panel tenant-wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        dir={ar ? 'rtl' : 'ltr'}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="tenant-request-modal__head">
          <div>
            <h2 id={titleId}>
              {report
                ? t('بلاغ جديد إلى إدارة العقار', 'New report to property management')
                : t('طلب جديد إلى المالك', 'New request to the landlord')}
            </h2>
            {!sent ? (
              <small className="tenant-wizard__count">
                {t(
                  `الخطوة ${index + 1} من ${steps.length}`,
                  `Step ${index + 1} of ${steps.length}`,
                )}
              </small>
            ) : null}
          </div>
          <button
            type="button"
            className="tenant-request-modal__close"
            aria-label={t('إغلاق', 'Close')}
            disabled={busy}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        {sent ? (
          <div className="tenant-request-modal__done">
            <p className="notice notice--success" role="status">
              {multiMaintenance
                ? t(
                    `أُرسلت طلبات الصيانة إلى المالك، لكل نوع صيانة طلب مستقل: ${sent}. وستصلك ردوده هنا وعلى بريدك.`,
                    `Your maintenance requests were sent to the landlord as separate requests: ${sent}. Their answers arrive here and by email.`,
                  )
                : report
                  ? t(
                      `أُرسل بلاغك برقم ${sent} إلى المسؤولين عن إدارة العقار مباشرة بحسب صلاحياتهم، وسيصلك ردهم هنا وعلى بريدك.`,
                      `Your report ${sent} went straight to the people who manage the property; their answer arrives here and by email.`,
                    )
                  : t(
                      `أُرسل طلبك برقم ${sent} إلى المالك مباشرة، وسيصلك رده هنا وعلى بريدك.`,
                      `Your request ${sent} went straight to the landlord; their answer arrives here and by email.`,
                    )}
            </p>
            {videoFailed ? (
              <p className="notice notice--error" role="alert">
                {t(
                  'وصل الطلب مع المرفقات الأخرى، لكن تعذّر رفع الفيديو. يمكنك إرفاقه لاحقاً من الطلب نفسه في قائمة طلباتك.',
                  'The request arrived with your other attachments, but the video could not be uploaded. You can add it later from the request in your list.',
                )}
              </p>
            ) : null}
            <button type="button" className="button button--primary" onClick={onClose}>
              {t('تم', 'Done')}
            </button>
          </div>
        ) : (
          <form className="tenant-request-form" noValidate onSubmit={(event) => void submit(event)}>
            <nav className="tenant-wizard__stepper" aria-label={t('خطوات الطلب', 'Request steps')}>
              <ol>
                {steps.map((item, at) => (
                  <li
                    key={item}
                    className={at === index ? 'is-current' : at < index ? 'is-complete' : ''}
                    aria-current={at === index ? 'step' : undefined}
                  >
                    <span className="tenant-wizard__step-number">{at + 1}</span>
                    <span className="tenant-wizard__step-label">{stepLabels[item]}</span>
                  </li>
                ))}
              </ol>
            </nav>
            {lease && step !== 'property' ? (
              <div className="tenant-wizard__context">
                <span>
                  🏠 <bdi>{leaseLabel(lease)}</bdi>
                </span>
                {type && step !== 'type' ? (
                  <span>
                    {isCheque && step === 'cheque'
                      ? t('طلب بخصوص شيك', 'Cheque request')
                      : tenantRequestTypeLabel(type, ar)}
                  </span>
                ) : null}
                {categoryLabel && step !== 'type' && step !== 'category' ? (
                  <span>{categoryLabel}</span>
                ) : null}
                {isCheque && cheque && step !== 'cheque' ? (
                  <span>
                    {t('شيك', 'Cheque')} <bdi>{cheque.number}</bdi>
                  </span>
                ) : null}
              </div>
            ) : null}

            <TenantDebtAlert
              items={(step === 'property' || !lease ? leases : [lease]).flatMap((item) =>
                item.fromStay
                  ? []
                  : (item.debtWarnings ??
                    item.arrears.map((entry) => ({
                      ...entry,
                      currency: item.currency,
                      overdue: true,
                    }))),
              )}
              locale={locale}
              audience="tenant"
            />
            {type === 'lease_cancel' && openCancel ? (
              <div className="tenant-request-form__arrears" role="note">
                <strong>
                  {t(
                    `لديك طلب إلغاء مفتوح برقم ${openCancel.reference}`,
                    `You already have an open cancellation request ${openCancel.reference}`,
                  )}
                </strong>
                <p>
                  {t(
                    'لا يمكن تقديم طلب إلغاء آخر. تابع الطلب الحالي وأرسل رسائلك في المحادثة، وسيصل رد المالك هناك.',
                    'Another cancellation request cannot be filed. Follow the current request and send messages in the chat; the landlord’s replies arrive there.',
                  )}
                </p>
                <SoftPortalLink
                  className="button button--primary button--tiny"
                  href={`/tenant/requests?focus=${encodeURIComponent(openCancel.id)}`}
                  onClick={onClose}
                >
                  {t('فتح محادثة المتابعة', 'Open the follow-up chat')}
                </SoftPortalLink>
              </div>
            ) : null}
            {cancelArrears.length && step === 'category' ? (
              <LeaseCancelArrearsNotice
                items={cancelArrears}
                locale={locale}
                rule={cancelRule}
                acknowledged={cancelAck}
                onAcknowledge={setCancelAck}
              />
            ) : null}
            {type === 'lease_cancel' && lease?.endsOn && step === 'category' ? (
              <p className="tenant-wizard__intro">
                {leaseEnded
                  ? t(
                      `انتهى العقد في ${formatLeaseDay(lease.endsOn, ar)}.`,
                      `The lease ended on ${formatLeaseDay(lease.endsOn, ar)}.`,
                    )
                  : t(
                      `العقد ساري إلى ${formatLeaseDay(lease.endsOn, ar)}.`,
                      `The lease is valid until ${formatLeaseDay(lease.endsOn, ar)}.`,
                    )}
              </p>
            ) : null}
            <h3 ref={headingRef} tabIndex={-1} className="tenant-wizard__heading">
              {headings[step]}
            </h3>

            {step === 'property' ? (
              <>
                <p className="tenant-wizard__intro">
                  {t(
                    'اختر العقار الذي تريد تقديم الطلب بشأنه.',
                    'Choose the property this request is about.',
                  )}
                </p>
                <div className="tenant-wizard__list">
                  {leases.map((item) => {
                    const info = propertyInfo.find((entry) => entry.leaseId === item.id);
                    const property = info ? localized(info.propertyAr, info.propertyEn, ar) : '';
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className={`tenant-wizard__option tenant-wizard__option--row${leaseId === item.id || (!leaseId && initialLease === item.id) ? ' is-selected' : ''}`}
                        onClick={() => chooseProperty(item)}
                      >
                        <span className="tenant-wizard__icon" aria-hidden="true">
                          🏠
                        </span>
                        <span className="tenant-wizard__copy">
                          <strong>
                            <bdi>{property || item.label}</bdi>
                          </strong>
                          {property ? (
                            <small>
                              <bdi>{item.label}</bdi>
                            </small>
                          ) : null}
                          {info ? (
                            <small>
                              {t('مدة العقد: ', 'Lease period: ')}
                              <bdi dir="ltr">
                                {info.startsOn} — {info.endsOn}
                              </bdi>
                            </small>
                          ) : null}
                        </span>
                        <span className="tenant-wizard__arrow" aria-hidden="true">
                          {ar ? '‹' : '›'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}

            {step === 'type' ? (
              <div className="tenant-wizard__grid">
                {GROUPS.filter(
                  (group) =>
                    (!lease?.fromStay || requestAllowedForStay(group.type)) &&
                    (!leaseEnded || group.type === 'lease_cancel'),
                ).map((group) => {
                  const selected =
                    group.type === 'cheque_postpone' ? isCheque : type === group.type;
                  return (
                    <button
                      type="button"
                      key={group.type}
                      className={`tenant-wizard__option${selected ? ' is-selected' : ''}`}
                      onClick={() => chooseType(group.type)}
                    >
                      <span className="tenant-wizard__icon" aria-hidden="true">
                        {group.icon}
                      </span>
                      <span className="tenant-wizard__copy">
                        <strong>
                          {group.type === 'cheque_postpone'
                            ? t('طلب بخصوص شيك', 'Cheque request')
                            : tenantRequestTypeLabel(group.type, ar)}
                        </strong>
                        <small>{ar ? group.ar : group.en}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {step === 'cheque' ? (
              chequeError ? (
                <div className="tenant-wizard__empty" role="alert">
                  <p>{t('تعذّر تحميل الشيكات.', 'The cheques could not be loaded.')}</p>
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => setChequeReload((value) => value + 1)}
                  >
                    {t('إعادة المحاولة', 'Try again')}
                  </button>
                </div>
              ) : chequeData === null ? (
                <p className="tenant-wizard__empty" role="status">
                  {t('جارٍ تحميل الشيكات…', 'Loading cheques…')}
                </p>
              ) : chequeData.length === 0 ? (
                <p className="tenant-wizard__empty">
                  {t('لا توجد شيكات مسجلة باسمك.', 'There are no cheques registered in your name.')}
                </p>
              ) : (
                <>
                  {chequeData.length > 5 ? (
                    <input
                      className="input"
                      type="search"
                      value={chequeSearch}
                      onChange={(event) => setChequeSearch(event.target.value)}
                      placeholder={t(
                        'ابحث برقم الشيك أو البنك أو التاريخ',
                        'Search by cheque number, bank or date',
                      )}
                      aria-label={t('البحث في الشيكات', 'Search cheques')}
                    />
                  ) : null}
                  <div className="tenant-wizard__list">
                    {ownCheques.map(renderCheque)}
                    {!ownCheques.length ? (
                      <p className="muted">
                        {search
                          ? t(
                              'لا توجد نتائج مطابقة في هذا العقار.',
                              'No matching cheques for this property.',
                            )
                          : t(
                              'لا توجد شيكات مسجلة لهذا العقار.',
                              'There are no cheques registered for this property.',
                            )}
                      </p>
                    ) : null}
                  </div>
                  {otherCheques.length ? (
                    <>
                      <h4 className="tenant-wizard__subheading">
                        {t(
                          'شيكاتك في العقارات والعقود الأخرى',
                          'Your cheques on other properties and leases',
                        )}
                      </h4>
                      <p className="tenant-wizard__intro">
                        {t(
                          'عند اختيار أحدها يُرسل الطلب إلى مالك العقار المرتبط بالشيك.',
                          'Choosing one sends the request to the landlord of the property linked to that cheque.',
                        )}
                      </p>
                      <div className="tenant-wizard__list">
                        {otherCheques.map((item) => (
                          <div key={item.id} className="tenant-wizard__cheque-group">
                            <small>
                              {[
                                localized(item.propertyAr, item.propertyEn, ar),
                                localized(item.unitAr, item.unitEn, ar),
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </small>
                            {renderCheque(item)}
                          </div>
                        ))}
                      </div>
                    </>
                  ) : null}
                </>
              )
            ) : null}

            {step === 'category' && isMaintenance ? (
              <p className="tenant-wizard__intro">
                {t(
                  'يمكنك اختيار أكثر من نوع صيانة، ثم اضغط «التالي».',
                  'You can choose more than one maintenance type, then select “Next”.',
                )}
                {maintenanceTypes.length
                  ? t(
                      ` تم اختيار ${maintenanceTypes.length}.`,
                      ` ${maintenanceTypes.length} selected.`,
                    )
                  : ''}
              </p>
            ) : null}

            {step === 'category' && type ? (
              isCheque ? (
                <div className="tenant-wizard__grid">
                  {chequeActionsFor(cheque?.status ?? 'pending').map((action) => (
                    <button
                      type="button"
                      key={action}
                      className={`tenant-wizard__option${contextualAction === action ? ' is-selected' : ''}`}
                      onClick={() => chooseCategory(action)}
                    >
                      <span className="tenant-wizard__copy">
                        <strong>{tenantRequestTypeLabel(action, ar)}</strong>
                        {action === 'cheque_paid' ? (
                          <small>{t('يتطلب إرفاق إثبات الدفع', 'Requires proof of payment')}</small>
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div
                  className={`tenant-wizard__grid${type === 'maintenance' ? ' tenant-wizard__grid--three' : ''}`}
                >
                  {GUIDE_CATEGORIES[type]?.options.map((option) => (
                    <button
                      type="button"
                      key={option.id}
                      className={`tenant-wizard__option${(isMaintenance ? maintenanceTypes.includes(option.id) : category === option.id) ? ' is-selected' : ''}`}
                      aria-pressed={
                        isMaintenance
                          ? maintenanceTypes.includes(option.id)
                          : category === option.id
                      }
                      onClick={() => chooseCategory(option.id)}
                    >
                      {option.icon ? (
                        <span className="tenant-wizard__icon" aria-hidden="true">
                          {option.icon}
                        </span>
                      ) : null}
                      <span className="tenant-wizard__copy">
                        <strong>{ar ? option.ar : option.en}</strong>
                        {type === 'lease_cancel' && lease?.endsOn ? (
                          <small>
                            {leaseEnded
                              ? t(
                                  `انتهى العقد في ${formatLeaseDay(lease.endsOn, ar)}`,
                                  `Lease ended on ${formatLeaseDay(lease.endsOn, ar)}`,
                                )
                              : t(
                                  `العقد ساري إلى ${formatLeaseDay(lease.endsOn, ar)}`,
                                  `Lease valid until ${formatLeaseDay(lease.endsOn, ar)}`,
                                )}
                          </small>
                        ) : null}
                      </span>
                      {isMaintenance ? (
                        <span
                          className={`tenant-wizard__checkbox${maintenanceTypes.includes(option.id) ? ' is-checked' : ''}`}
                          aria-hidden="true"
                        >
                          {maintenanceTypes.includes(option.id) ? '✓' : ''}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )
            ) : null}

            {step === 'specific' && type ? (
              <div className="tenant-wizard__stack">
                <p className="tenant-wizard__intro">{tenantRequestTypeHint(type, ar)}</p>
                {needsDate ? (
                  <label>
                    <span>
                      {type === 'cheque_postpone'
                        ? t('التاريخ الجديد المقترح للشيك', 'Proposed new cheque date')
                        : type === 'cheque_advance'
                          ? t('التاريخ الأسبق المقترح لصرف الشيك', 'Proposed earlier cheque date')
                          : t('تاريخ الإخلاء المقترح', 'Proposed move-out date')}
                    </span>
                    <input
                      className="input"
                      type="date"
                      required
                      dir="ltr"
                      min={
                        cheque && type === 'cheque_postpone'
                          ? shiftDay(cheque.dueOn, 1)
                          : type === 'lease_cancel'
                            ? today
                            : undefined
                      }
                      max={
                        cheque && type === 'cheque_advance' ? shiftDay(cheque.dueOn, -1) : undefined
                      }
                      value={proposedDate}
                      onChange={(event) => setProposedDate(event.target.value)}
                    />
                  </label>
                ) : null}
                {type === 'report_staff' ? (
                  <label>
                    <span>{t('اسم الموظف أو وصفه', 'Staff member’s name or description')}</span>
                    <input
                      className="input"
                      required
                      maxLength={120}
                      value={staffName}
                      onChange={(event) => setStaffName(event.target.value)}
                    />
                  </label>
                ) : null}
                {fields
                  .map((def) => {
                    const id = `${fieldId}-${def.id}`;
                    const value = specifics[def.id] ?? '';
                    const update = (nextValue: string) =>
                      setSpecifics((current) => ({ ...current, [def.id]: nextValue }));
                    return (
                      <label key={def.id} htmlFor={id}>
                        <span>
                          {ar ? def.label.ar : def.label.en}
                          {def.required ? '' : t(' (اختياري)', ' (optional)')}
                        </span>
                        {def.kind === 'select' ? (
                          <select
                            id={id}
                            className="input"
                            required={def.required}
                            value={value}
                            onChange={(event) => update(event.target.value)}
                          >
                            <option value="">{t('اختر…', 'Choose…')}</option>
                            {def.options?.map((option) => (
                              <option key={option.id} value={option.id}>
                                {ar ? option.ar : option.en}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            id={id}
                            className="input"
                            type={
                              def.kind === 'date'
                                ? 'date'
                                : def.kind === 'number'
                                  ? 'number'
                                  : 'text'
                            }
                            dir={def.kind === 'date' || def.kind === 'number' ? 'ltr' : undefined}
                            min={def.kind === 'number' ? 1 : undefined}
                            max={
                              def.kind === 'number'
                                ? 999
                                : (def.id === 'paymentDate' && proof) || def.id === 'incidentDate'
                                  ? today
                                  : undefined
                            }
                            maxLength={300}
                            required={def.required}
                            value={value}
                            onChange={(event) => update(event.target.value)}
                          />
                        )}
                      </label>
                    );
                  })}
              </div>
            ) : null}

            {step === 'priority' && type ? (
              <div className="tenant-wizard__stack">
                {type === 'maintenance' && lease?.maintenanceBlocked ? (
                  <ArrearsGate ar={ar} locale={locale} lease={lease} />
                ) : null}
                <div className="tenant-wizard__grid">
                  {(
                    [
                      ['low', t('يمكن التعامل معه لاحقاً', 'Can be handled later')],
                      ['normal', t('ضمن المواعيد المعتادة', 'Within the usual timeframe')],
                      ['high', t('يحتاج إلى متابعة سريعة', 'Needs prompt attention')],
                      ['urgent', t('يحتاج إلى تدخل فوري', 'Needs immediate action')],
                    ] as Array<[Priority, string]>
                  ).map(([value, hint]) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={priority === value}
                      className={`tenant-wizard__option tenant-wizard__priority tenant-wizard__priority--${value}${priority === value ? ' is-selected' : ''}`}
                      onClick={() => {
                        setPriority(value);
                        if (value !== 'urgent') setEmergency('');
                        setError(null);
                      }}
                    >
                      <span className="tenant-wizard__dot" aria-hidden="true" />
                      <span className="tenant-wizard__copy">
                        <strong>{guidePriorityLabel(value, ar)}</strong>
                        <small>{hint}</small>
                      </span>
                    </button>
                  ))}
                </div>
                {type === 'maintenance' && priority === 'urgent' ? (
                  <fieldset className="tenant-request-form__urgent">
                    <label className="tenant-request-form__check">
                      <input
                        type="checkbox"
                        checked={Boolean(emergency)}
                        onChange={(event) => setEmergency(event.target.checked ? 'building' : '')}
                      />
                      <span>
                        {t(
                          'طلب صيانة مستعجل يخص المبنى أو سلامته أو سلامة القاطنين فيه',
                          'Urgent maintenance about the building, its safety or the occupants’ safety',
                        )}
                      </span>
                    </label>
                    {emergency ? (
                      <>
                        <select
                          className="input"
                          aria-label={t('نوع حالة الطوارئ', 'Type of emergency')}
                          value={emergency}
                          onChange={(event) => setEmergency(event.target.value as EmergencyScope)}
                        >
                          {EMERGENCY_SCOPES.map((scope) => (
                            <option key={scope} value={scope}>
                              {emergencyScopeLabel(scope, ar)}
                            </option>
                          ))}
                        </select>
                        <small className="muted">
                          {t(
                            'ستتحقق الإدارة من صحة الحالة المستعجلة؛ إن لم تكن كذلك يُعامل الطلب كصيانة عادية.',
                            'Management verifies the urgency; if it is not urgent the request is handled as ordinary maintenance.',
                          )}
                        </small>
                      </>
                    ) : null}
                  </fieldset>
                ) : null}
              </div>
            ) : null}

            {step === 'details' && isMaintenance ? (
              <div
                className={`tenant-wizard__stack${multiMaintenance ? ' tenant-wizard__stack--multiple' : ''}`}
              >
                <p className="tenant-wizard__intro">
                  {multiMaintenance
                    ? t(
                        'اشرح كل مشكلة واذكر مكانها داخل العقار في الوصف نفسه. سيُرسل كل نوع كطلب مستقل ليسهل على المالك متابعته.',
                        'Describe each problem and mention where it is in the property in the same description. Each type is sent as its own request so the landlord can follow it up.',
                      )
                    : t(
                        'اشرح مشكلة الصيانة واذكر مكانها داخل العقار.',
                        'Describe the maintenance problem and mention where it is in the property.',
                      )}
                </p>
                {maintenanceTypes.map((id) => (
                  <section key={id} className="tenant-wizard__maintenance" data-maintenance={id}>
                    <label htmlFor={`${fieldId}-details-${id}`}>
                      <span>
                        {t(
                          `تفاصيل مشكلة ${maintenanceLabel(id)}`,
                          `${maintenanceLabel(id)} problem details`,
                        )}
                      </span>
                      <textarea
                        id={`${fieldId}-details-${id}`}
                        className="input"
                        rows={multiMaintenance ? 4 : 6}
                        maxLength={NOTE_TRANSLATE_MAX}
                        required
                        readOnly={translating}
                        value={maintenanceItem(id).description}
                        dir="auto"
                        placeholder={t(
                          'مثال: تسرب مياه تحت مغسلة المطبخ منذ يومين.',
                          'Example: Water has been leaking under the kitchen sink for two days.',
                        )}
                        onChange={(event) =>
                          updateMaintenance(id, { description: event.target.value })
                        }
                      />
                    </label>
                    <small className="muted tenant-wizard__counter">
                      {maintenanceItem(id).description.length} / {NOTE_TRANSLATE_MAX}
                    </small>
                    <RequestDescriptionTranslation
                      value={maintenanceItem(id).description}
                      locale={locale}
                    />
                  </section>
                ))}
                <label htmlFor={`${fieldId}-visitTime`}>
                  <span>
                    {t(
                      'الوقت المناسب لزيارة الفني (اختياري)',
                      'Preferred technician visit time (optional)',
                    )}
                  </span>
                  <select
                    id={`${fieldId}-visitTime`}
                    className="input"
                    disabled={translating}
                    value={specifics.visitTime ?? ''}
                    onChange={(event) =>
                      setSpecifics((current) => ({ ...current, visitTime: event.target.value }))
                    }
                  >
                    <option value="">{t('اختر…', 'Choose…')}</option>
                    {fields
                      .find((def) => def.id === 'visitTime')
                      ?.options?.map((option) => (
                        <option key={option.id} value={option.id}>
                          {ar ? option.ar : option.en}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            ) : null}

            {step === 'details' && type && !isMaintenance ? (
              <>
                <label>
                  <span>{t('التفاصيل', 'Details')}</span>
                  <textarea
                    className="input"
                    rows={6}
                    maxLength={NOTE_TRANSLATE_MAX}
                    required
                    readOnly={translating}
                    value={description}
                    placeholder={tenantRequestTypeHint(type, ar)}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </label>
                <small className="muted tenant-wizard__counter">
                  {description.length} / {NOTE_TRANSLATE_MAX}
                </small>
                <RequestDescriptionTranslation value={description} locale={locale} />
              </>
            ) : null}

            {step === 'undertaking' && type === 'lease_cancel' && lease ? (
              <div className="tenant-wizard__stack">
                <LeaseCancelLetter
                  locale={locale}
                  side="tenant"
                  propertyLabel={leaseLabel(lease)}
                  previewSign={{ moveOutOn: proposedDate }}
                  preview={cancelPreview}
                  signed={cancelSigned}
                />
                <label className="tenant-request-form__check">
                  <input
                    type="checkbox"
                    checked={cancelSigned}
                    onChange={(event) => setCancelSigned(event.target.checked)}
                  />
                  <span>
                    {t(
                      'أقر بأنني اطلعت على هذا الإقرار وفهمت جميع بنوده، وأوافق عليه، ويُعد تأشيري هذا توقيعاً إلكترونياً صادراً مني.',
                      'I acknowledge that I have read this undertaking, understood every clause, and agree to it. This tick is my electronic signature.',
                    )}
                  </span>
                </label>
              </div>
            ) : null}

            {step === 'identity' && type === 'lease_cancel' ? (
              <LeaseCancelIdentity
                locale={locale}
                photos={identityPhotos}
                onPhotos={setIdentityPhotos}
                onReading={setReading}
              />
            ) : null}

            {step === 'attachments' && type && lease ? (
              (() => {
                const review = (
                <section className="tenant-wizard__review">
                  <h4>{t('مراجعة الطلب', 'Review your request')}</h4>
                  {isMaintenance ? (
                    <div className="tenant-wizard__photo-warning" role="note">
                      <strong>
                        {t(
                          'تنبيه: يجب إرفاق صورة لكل مشكلة على حدة',
                          'Important: attach a separate photo for each problem',
                        )}
                      </strong>
                      <p>
                        {t(
                          `أرفق صورة واحدة على الأقل تحت كل نوع صيانة قبل إرسال الطلب. يمكنك إرفاق حتى ${TENANT_REQUEST_PHOTOS_MAX} صور لكل مشكلة.`,
                          `Attach at least one photo under each maintenance type before sending. You can attach up to ${TENANT_REQUEST_PHOTOS_MAX} photos for each problem.`,
                        )}
                      </p>
                      <ul>
                        {maintenanceTypes.map((id) => {
                          const count = maintenanceItem(id).photos.length;
                          return (
                            <li key={id} className={count ? 'is-complete' : ''}>
                              <span>{maintenanceLabel(id)}</span>
                              <span>
                                {count
                                  ? t(`تم إرفاق الصور: ${count}`, `Photos attached: ${count}`)
                                  : t('لم تُرفق صورة بعد', 'No photo attached yet')}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                  <dl>
                    <div>
                      <dt>{t('العقار', 'Property')}</dt>
                      <dd>
                        <bdi>{leaseLabel(lease)}</bdi>
                      </dd>
                    </div>
                    <div>
                      <dt>{t('نوع الطلب', 'Request type')}</dt>
                      <dd>
                        {[tenantRequestTypeLabel(type, ar), categoryLabel]
                          .filter(Boolean)
                          .join(' · ')}
                      </dd>
                    </div>
                    {isCheque && cheque ? (
                      <div>
                        <dt>{t('الشيك', 'Cheque')}</dt>
                        <dd>
                          <bdi>{cheque.number}</bdi> ·{' '}
                          {formatMoney(cheque.amountMinor, cheque.currency, locale)} ·{' '}
                          <bdi dir="ltr">{cheque.dueOn}</bdi>
                        </dd>
                      </div>
                    ) : null}
                    {needsDate && proposedDate ? (
                      <div>
                        <dt>{t('التاريخ المقترح', 'Proposed date')}</dt>
                        <dd>
                          <bdi dir="ltr">{proposedDate}</bdi>
                        </dd>
                      </div>
                    ) : null}
                    {type === 'report_staff' && staffName ? (
                      <div>
                        <dt>{t('الموظف المعني', 'Staff member')}</dt>
                        <dd>{staffName}</dd>
                      </div>
                    ) : null}
                    {fields
                      .filter(
                        (def) => specifics[def.id]?.trim(),
                      )
                      .map((def) => (
                        <div key={def.id}>
                          <dt>{ar ? def.label.ar : def.label.en}</dt>
                          <dd>
                            <bdi>{guideFieldValue(def, specifics[def.id]!, ar)}</bdi>
                          </dd>
                        </div>
                      ))}
                    <div>
                      <dt>{t('الأولوية', 'Priority')}</dt>
                      <dd>{guidePriorityLabel(priority, ar)}</dd>
                    </div>
                    {isMaintenance ? null : (
                      <div>
                        <dt>{t('التفاصيل', 'Details')}</dt>
                        <dd className="tenant-wizard__details">
                          <BilingualDescription text={savedDescription('general', description)} />
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>
                );
                return (
              <>
                {isMaintenance ? review : null}
                {isMaintenance ? (
                  <div
                    className={`tenant-wizard__stack${multiMaintenance ? ' tenant-wizard__stack--multiple' : ''}`}
                  >
                    {maintenanceTypes.map((id) => (
                      <section
                        key={id}
                        className={`tenant-wizard__maintenance${maintenanceItem(id).photos.length ? '' : ' is-missing-photo'}`}
                        data-maintenance={id}
                      >
                        <h4>{maintenanceLabel(id)}</h4>
                        <p className="tenant-wizard__details tenant-wizard__intro">
                          <BilingualDescription
                            text={savedDescription(
                              `maintenance:${id}`,
                              maintenanceItem(id).description,
                            )}
                          />
                        </p>
                        <MaintenancePhotos
                          ar={ar}
                          label={maintenanceLabel(id)}
                          photos={maintenanceItem(id).photos}
                          onChange={(nextPhotos) => {
                            updateMaintenance(id, { photos: nextPhotos });
                            if (!partialMaintenance) setError(null);
                          }}
                          reading={reading}
                          onReading={setReading}
                          disabled={busy || partialMaintenance}
                        />
                        {sentMaintenance[id] ? (
                          <small>
                            {t('أُرسل برقم ', 'Sent as ')}
                            <bdi>{sentMaintenance[id]!.reference}</bdi>
                          </small>
                        ) : null}
                      </section>
                    ))}
                    {!multiMaintenance ? (
                      <RequestAttachments
                        extraOnly
                        ar={ar}
                        photos={photos}
                        onPhotos={setPhotos}
                        video={video}
                        onVideo={setVideo}
                        pdf={pdf}
                        onPdf={setPdf}
                        required={false}
                        proof={false}
                        reading={reading}
                        onReading={setReading}
                      />
                    ) : null}
                  </div>
                ) : (
                  <RequestAttachments
                    ar={ar}
                    photos={photos}
                    onPhotos={setPhotos}
                    video={video}
                    onVideo={setVideo}
                    pdf={pdf}
                    onPdf={setPdf}
                    required={required}
                    proof={proof}
                    reading={reading}
                    onReading={setReading}
                  />
                )}

                {!isMaintenance ? review : null}
              </>
                );
              })()
            ) : null}

            {error ? (
              <p className="notice notice--error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="tenant-wizard__footer">
              {index > 0 ? (
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={busy || reading || partialMaintenance || translating}
                  onClick={back}
                >
                  {t('السابق', 'Back')}
                </button>
              ) : (
                <button type="button" className="button button--quiet" onClick={onClose}>
                  {t('إلغاء', 'Cancel')}
                </button>
              )}
              {step === 'attachments' || step === 'identity' ? (
                <button
                  key="send"
                  type="submit"
                  className="button button--primary"
                  disabled={
                    busy ||
                    reading ||
                    gated ||
                    cancelBlocked ||
                    (cancelNeedsAck && !cancelAck) ||
                    Boolean(type === 'lease_cancel' && openCancel) ||
                    (step === 'identity' && (!cancelSigned || !identityPhotosReady(identityPhotos))) ||
                    (step === 'attachments' &&
                      !isMaintenance &&
                      required &&
                      !photos.length &&
                      !pdf &&
                      !activeVideo)
                  }
                >
                  {busy
                    ? t('جارٍ الإرسال…', 'Sending…')
                    : partialMaintenance
                      ? t('إرسال الطلبات المتبقية', 'Send remaining requests')
                      : report
                        ? t('إرسال البلاغ', 'Send report')
                        : multiMaintenance
                          ? t(
                              `إرسال ${maintenanceTypes.length} طلبات إلى المالك`,
                              `Send ${maintenanceTypes.length} requests to landlord`,
                            )
                          : t('إرسال إلى المالك', 'Send to landlord')}
                </button>
              ) : (step === 'category' && isMaintenance) ||
                step === 'specific' ||
                step === 'priority' ||
                step === 'title' ||
                step === 'details' ||
                step === 'undertaking' ? (
                <button
                  key="next"
                  type="submit"
                  className="button button--primary"
                  disabled={
                    translating ||
                    cancelBlocked ||
                    (cancelNeedsAck && !cancelAck) ||
                    Boolean(type === 'lease_cancel' && openCancel) ||
                    (step === 'priority' && (!priority || gated)) ||
                    (step === 'category' && isMaintenance && !maintenanceTypes.length) ||
                    (step === 'undertaking' && !cancelSigned)
                  }
                >
                  {translating ? t('جارٍ الترجمة…', 'Translating…') : t('التالي', 'Next')}
                </button>
              ) : null}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
