import { MESSAGE_TEMPLATE_DATA } from '@/lib/message-template-data';
import {
  ADDITIONAL_MESSAGE_TEMPLATES,
  type MessageTemplateDefinition,
} from '@/lib/message-templates-shared';

export const MESSAGE_TEMPLATES: readonly MessageTemplateDefinition[] = [
  ADDITIONAL_MESSAGE_TEMPLATES[0]!,
  ...MESSAGE_TEMPLATE_DATA.map((item) => ({
    ...item,
    whatsapp:
      item.id === 'maintenance-payment-links-1'
        ? ('automatic' as const)
        : item.id.startsWith('accounting-send-neon') || item.id === 'team-neon-1'
          ? ('manual' as const)
          : ('none' as const),
  })),
  ...ADDITIONAL_MESSAGE_TEMPLATES.slice(1),
];

const byId = new Map(MESSAGE_TEMPLATES.map((item) => [item.id, item]));

export function messageTemplate(id: string | null | undefined): MessageTemplateDefinition {
  return (id && byId.get(id)) || byId.get('general')!;
}

export function isMessageTemplate(id: string): boolean {
  return byId.has(id);
}
