'use client';

import { useEffect, useState } from 'react';
import type { MessageTemplateStore } from '@/lib/message-templates-shared';
import { renderConfiguredWhatsApp } from '@/lib/message-templates-shared';

let pending: Promise<MessageTemplateStore> | null = null;
let loadedAt = 0;

function load(): Promise<MessageTemplateStore> {
  if (!pending || Date.now() - loadedAt > 30_000) {
    loadedAt = Date.now();
    pending = (async () => {
      const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
      const response = await fetch('/api/notifications/share-templates', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: tabBoundAuthHeaders({ accept: 'application/json' }),
      });
      if (!response.ok) return {};
      const data = (await response.json()) as { store?: MessageTemplateStore };
      return data.store ?? {};
    })().catch(() => ({}));
  }
  return pending;
}

export function useWhatsAppShareStore(): MessageTemplateStore {
  const [store, setStore] = useState<MessageTemplateStore>({});
  useEffect(() => {
    let active = true;
    void load().then((value) => {
      if (active) setStore(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return store;
}

export function applySharedWhatsApp(
  store: MessageTemplateStore,
  templateId: string,
  text: string,
  title?: string,
): string {
  return renderConfiguredWhatsApp(
    {
      templateId,
      text,
      title,
      link: text.match(/https?:\/\/\S+/g)?.at(-1),
    },
    undefined,
    store,
  );
}
