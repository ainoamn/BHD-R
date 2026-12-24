import 'server-only';
import { aiChatJson, resolveAiEndpoint } from '@/lib/ai-chat';
import { machineTranslate } from '@/lib/machine-translate';

export type MarketplaceCopyKind = 'auction' | 'project' | 'service';

export type MarketplaceDraft = {
  engine: 'ai' | 'machine';
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  locationAr: string;
  locationEn: string;
};

const SYSTEM = [
  'You write bilingual real-estate marketplace copy for BHD R in Oman.',
  'Arabic is clear Modern Standard Arabic; English is professional.',
  'Use only the facts provided. Never invent prices, areas, permits, yields, or amenities.',
  'Keep numbers and place names accurate. Respond with one JSON object only.',
].join(' ');

function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

export async function translateMarketplaceText(
  oidcToken: string | null,
  text: string,
  target: 'ar' | 'en',
): Promise<{ engine: 'ai' | 'machine'; text: string }> {
  const source = text.trim();
  if (!source) return { engine: 'machine', text: '' };
  const endpoint = resolveAiEndpoint(oidcToken);
  if (endpoint) {
    try {
      const result = await aiChatJson(
        endpoint,
        SYSTEM,
        `Translate into ${target === 'ar' ? 'Arabic' : 'English'}. Return {"text": string}.`,
        { text: source },
        'marketplace translate',
      );
      const translated = asText(result.text);
      if (translated) return { engine: 'ai', text: translated.slice(0, 2000) };
    } catch {
      /* machine fallback */
    }
  }
  const machine = await machineTranslate(source, target);
  return { engine: 'machine', text: (machine || source).slice(0, 2000) };
}

export async function fillMarketplacePair(
  oidcToken: string | null,
  arabic: string,
  english: string,
): Promise<{ ar: string; en: string }> {
  const ar = arabic.trim();
  const en = english.trim();
  if (ar && !en) {
    const translated = await translateMarketplaceText(oidcToken, ar, 'en');
    return { ar, en: translated.text || ar };
  }
  if (en && !ar) {
    const translated = await translateMarketplaceText(oidcToken, en, 'ar');
    return { ar: translated.text || en, en };
  }
  return { ar, en };
}

export async function draftMarketplaceCopy(
  oidcToken: string | null,
  input: {
    kind: MarketplaceCopyKind;
    title?: string;
    location?: string;
    facts?: string;
    locale: 'ar' | 'en';
  },
): Promise<MarketplaceDraft> {
  const title = (input.title ?? '').trim();
  const location = (input.location ?? '').trim();
  const facts = (input.facts ?? '').trim();
  const endpoint = resolveAiEndpoint(oidcToken);
  if (endpoint) {
    try {
      const result = await aiChatJson(
        endpoint,
        SYSTEM,
        [
          `Draft a ${input.kind} listing.`,
          'Return {"titleAr","titleEn","descriptionAr","descriptionEn","locationAr","locationEn"}.',
          'Descriptions are 2-4 short sentences. Do not add unverified claims.',
        ].join(' '),
        { title, location, facts, locale: input.locale, kind: input.kind },
        'marketplace draft',
      );
      const draft: MarketplaceDraft = {
        engine: 'ai',
        titleAr: asText(result.titleAr, title).slice(0, 160),
        titleEn: asText(result.titleEn, title).slice(0, 160),
        descriptionAr: asText(result.descriptionAr, facts || title).slice(0, 2000),
        descriptionEn: asText(result.descriptionEn, facts || title).slice(0, 2000),
        locationAr: asText(result.locationAr, location).slice(0, 160),
        locationEn: asText(result.locationEn, location).slice(0, 160),
      };
      if (draft.titleAr || draft.titleEn) return draft;
    } catch {
      /* machine fallback */
    }
  }

  const sourceTitle = title || facts.slice(0, 80);
  const sourceLocation = location || (input.locale === 'ar' ? 'عُمان' : 'Oman');
  const sourceDesc = facts || title;
  const titlePair = await fillMarketplacePair(
    oidcToken,
    input.locale === 'ar' ? sourceTitle : '',
    input.locale === 'en' ? sourceTitle : '',
  );
  const locationPair = await fillMarketplacePair(
    oidcToken,
    input.locale === 'ar' ? sourceLocation : '',
    input.locale === 'en' ? sourceLocation : '',
  );
  const descPair = await fillMarketplacePair(
    oidcToken,
    input.locale === 'ar' ? sourceDesc : '',
    input.locale === 'en' ? sourceDesc : '',
  );
  return {
    engine: 'machine',
    titleAr: titlePair.ar || titlePair.en,
    titleEn: titlePair.en || titlePair.ar,
    descriptionAr: descPair.ar || descPair.en,
    descriptionEn: descPair.en || descPair.ar,
    locationAr: locationPair.ar || locationPair.en,
    locationEn: locationPair.en || locationPair.ar,
  };
}
