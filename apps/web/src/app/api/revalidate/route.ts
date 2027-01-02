import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';

const ALLOWED_TAGS = new Set(['public-listings', 'sitemap']);

function secretsMatch(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * On-demand cache invalidation for public listings.
 * POST { "tags": ["public-listings"] } with header x-revalidate-secret.
 */
export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET?.trim();
  const provided = request.headers.get('x-revalidate-secret') ?? '';
  if (!secret || !secretsMatch(provided, secret)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as { tags?: string[] } | null;
  const requested = body?.tags?.filter((tag) => typeof tag === 'string' && tag.length > 0) ?? [
    'public-listings',
  ];
  const tags = [...new Set(requested.filter((tag) => ALLOWED_TAGS.has(tag)))].slice(0, 8);
  if (tags.length === 0) {
    return NextResponse.json({ error: 'invalid_tags' }, { status: 400 });
  }
  for (const tag of tags) {
    revalidateTag(tag, 'max');
  }
  return NextResponse.json({ revalidated: true, tags });
}
