'use client';

import { applySharedWhatsApp, useWhatsAppShareStore } from '@/components/use-whatsapp-share-template';
import { accountingWhatsappShare } from '@/lib/accounting-print';

export function AccountingWhatsAppLink(props: Parameters<typeof accountingWhatsappShare>[0]) {
  const store = useWhatsAppShareStore();
  const url = new URL(accountingWhatsappShare(props));
  const text = url.searchParams.get('text') ?? '';
  const customized = applySharedWhatsApp(store, 'whatsapp-accounting-share', text, props.title);
  url.search = `?text=${encodeURIComponent(customized)}`;
  return (
    <a
      role="menuitem"
      className="accounting-act"
      href={url.toString()}
      target="_blank"
      rel="noopener noreferrer"
    >
      {props.locale === 'ar' ? 'واتساب' : 'WhatsApp'}
    </a>
  );
}
