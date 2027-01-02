/** Contact the guest typed with a booking reference: email or phone. */
export function stayGuestContactMatches(
  contact: string,
  stored: { email?: string | null; phone?: string | null },
): boolean {
  const typed = contact.trim();
  if (typed.length < 3 || typed.length > 120) return false;

  const email = stored.email?.trim().toLowerCase() ?? '';
  if (email && typed.toLowerCase() === email) return true;

  const typedDigits = typed.replace(/\D/g, '');
  const phoneDigits = (stored.phone ?? '').replace(/\D/g, '');
  if (typedDigits.length < 8 || phoneDigits.length < 8) return false;
  return typedDigits === phoneDigits || typedDigits.slice(-8) === phoneDigits.slice(-8);
}

export function normalizeStayReference(referenceCode: string): string {
  return referenceCode.trim().toUpperCase();
}
