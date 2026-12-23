'use client';

import { useRef, useState } from 'react';
import { UploadPrepareDialog } from '@/components/upload-prepare-dialog';
import { browserNextMutation, humanizeBrowserError } from '@/lib/api';

export function StaffPhotoReplace({
  ar,
  href,
  uploadPath,
  fileName,
  disabled,
  onReplaced,
}: {
  ar: boolean;
  href: string;
  uploadPath: string;
  fileName?: string | null | undefined;
  disabled?: boolean;
  onReplaced?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openCurrent() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(href, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('file_unavailable');
      const blob = await response.blob();
      const type = blob.type || 'image/jpeg';
      const name = fileName?.trim() || (type === 'application/pdf' ? 'document.pdf' : 'photo.jpg');
      setFile(new File([blob], name, { type }));
    } catch (caught) {
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusy(false);
    }
  }

  async function upload(next: File) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set('file', next);
      await browserNextMutation(uploadPath, { method: 'POST', body });
      setFile(null);
      onReplaced?.();
    } catch (caught) {
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="staff-photo-replace" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.35rem' }}>
      <button
        type="button"
        className="button button--secondary"
        disabled={disabled || busy}
        onClick={() => void openCurrent()}
      >
        {busy ? (ar ? 'جارٍ التجهيز…' : 'Preparing…') : ar ? 'تعديل الصورة وإعادة رفعها' : 'Edit photo and upload again'}
      </button>
      <button
        type="button"
        className="button button--quiet"
        disabled={disabled || busy}
        onClick={() => inputRef.current?.click()}
      >
        {ar ? 'استبدال بملف آخر' : 'Replace with another file'}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        hidden
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = '';
          if (next) setFile(next);
        }}
      />
      {error ? (
        <span role="alert" style={{ color: '#991b1b', fontWeight: 600 }}>
          {error}
        </span>
      ) : null}
      {file ? (
        <UploadPrepareDialog
          file={file}
          ar={ar}
          title={ar ? 'تعديل الصورة قبل إعادة الرفع' : 'Edit the photo before uploading again'}
          onCancel={() => setFile(null)}
          onConfirm={(next) => void upload(next)}
        />
      ) : null}
    </span>
  );
}
