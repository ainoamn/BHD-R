'use client';

import { NOTE_ATTACHMENT_MAX_FILES } from '@/lib/collection-event';

export function NoteAttachmentField({
  locale,
  files,
  onChange,
  label,
}: {
  locale: 'ar' | 'en';
  files: File[];
  onChange: (files: File[]) => void;
  label?: string;
}) {
  const ar = locale === 'ar';
  return (
    <label className="note-attachment-field">
      <span>{label || (ar ? 'رفع المستندات' : 'Upload documents')}</span>
      <input
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={(event) => {
          const next = [...(event.target.files ?? [])].slice(0, NOTE_ATTACHMENT_MAX_FILES);
          onChange(next);
        }}
      />
      {files.length ? (
        <ul>
          {files.map((file) => (
            <li key={`${file.name}-${file.size}`}>{file.name}</li>
          ))}
        </ul>
      ) : (
        <small>{ar ? 'يمكن إرفاق حتى 4 ملفات: صورة أو PDF' : 'Up to 4 images or PDF files'}</small>
      )}
    </label>
  );
}
