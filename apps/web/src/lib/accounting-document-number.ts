/** Normalize a manual voucher number such as an invoice, quotation, or receipt. */
export function normalizeDocumentNumber(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\s+/g, ' ').slice(0, 120);
  return trimmed.length > 0 ? trimmed : null;
}

/** Recover a known source number already written into a journal description. */
export function extractDocumentNumber(text: string | null | undefined): string | null {
  if (!text) return null;
  const patterns = [
    /\bINV-\d{4}-\d+\b/i,
    /\bSCH-[A-Z0-9-]+\b/i,
    /\bEXP-[A-Z0-9-]+\b/i,
    /\bST-[A-Z0-9]+\b/i,
    /\bRSV-[A-Z0-9]+\b/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[0]) return match[0].toUpperCase();
  }
  return null;
}

export function journalDocumentNumber(
  stored: string | null | undefined,
  description: string | null | undefined,
): string | null {
  return normalizeDocumentNumber(stored) ?? extractDocumentNumber(description);
}
