import {
  chequeMatchActionLabel,
  formatChequeMatchWhen,
  type ChequeMatchHistoryEntry,
} from '@/lib/cheque-match-return';
import { noteForLocale } from '@/lib/note-translation';

export function ChequeMatchHistory({
  history,
  ar,
}: {
  history: ChequeMatchHistoryEntry[];
  ar: boolean;
}) {
  if (!history.length) {
    return (
      <p className="muted" style={{ margin: 0 }}>
        {ar ? 'لا يوجد سجل إجراءات على هذا الشيك بعد.' : 'No actions recorded on this cheque yet.'}
      </p>
    );
  }

  return (
    <ol
      className="cheque-match-history"
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: '0.55rem',
      }}
    >
      {history
        .slice()
        .reverse()
        .map((entry, index) => (
          <li
            key={`${entry.at}-${entry.action}-${index}`}
            style={{
              border: '1px solid #f1d7a8',
              background: '#fff',
              borderRadius: '10px',
              padding: '0.65rem 0.75rem',
            }}
          >
            <strong style={{ display: 'block', color: '#92400e' }}>
              {chequeMatchActionLabel(entry.action, ar)}
            </strong>
            <p dir="auto" style={{ margin: '0.3rem 0 0', whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>
              {noteForLocale(entry.note, ar ? 'ar' : 'en')}
            </p>
            <p className="muted" style={{ margin: '0.3rem 0 0' }}>
              {[
                entry.actorName || (ar ? 'مستخدم غير مسجّل' : 'Unrecorded user'),
                formatChequeMatchWhen(entry.at, ar),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </li>
        ))}
    </ol>
  );
}
