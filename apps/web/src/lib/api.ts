export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function browserApiPath(path: string): string {
  if (!path.startsWith('/v1/')) throw new Error('Browser API path must begin with /v1/');
  // Same-origin BFF → Nest. Rewrites Origin to WEB_ORIGIN so CSRF accepts preview + prod.
  return `/api/backend${path}`;
}

function networkFailureMessage(error: unknown): string {
  if (
    error instanceof TypeError ||
    (error instanceof Error && /failed to fetch/i.test(error.message))
  ) {
    return 'تعذر الاتصال بالخادم. تحقق من الشبكة أو أعد المحاولة بعد لحظات.';
  }
  if (error instanceof Error) return error.message;
  return 'request_failed';
}

type PublicApiErrorPayload = {
  error?: {
    code?: string;
    message?: string;
    messageAr?: string;
    requestId?: string;
  };
};

function publicApiErrorMessage(payload: PublicApiErrorPayload | null, fallback: string): string {
  return payload?.error?.messageAr ?? payload?.error?.message ?? fallback;
}

/** Map browser/API errors to user-facing copy (never raw «Failed to fetch»). */
export function humanizeBrowserError(error: unknown, ar: boolean): string {
  if (error instanceof ApiError) {
    if (
      error.code === 'api_unreachable' ||
      error.code === 'network_error' ||
      error.status === 502 ||
      error.status === 503
    ) {
      return ar
        ? 'الخادم غير متاح أو يستيقظ. انتظر 20 ثانية ثم أعد المحاولة.'
        : 'Server unavailable or waking up. Wait 20 seconds and retry.';
    }
    if (/failed to fetch|network_error|api_unreachable|timed? ?out|aborted/i.test(error.message)) {
      return ar
        ? 'تعذر الاتصال بالخادم. تحقق من الشبكة ثم أعد المحاولة.'
        : 'Could not reach the server. Check your connection and retry.';
    }
    return error.message;
  }
  if (error instanceof Error) {
    if (/failed to fetch|network_error|load failed|aborted|timeout/i.test(error.message)) {
      return ar
        ? 'تعذر الاتصال بالخادم. انتظر قليلاً ثم أعد المحاولة.'
        : 'Could not reach the server. Wait a moment and retry.';
    }
    return error.message;
  }
  return ar ? 'تعذر إكمال الطلب. أعد المحاولة.' : 'Request failed. Please retry.';
}

let cachedNextCsrfToken: string | null = null;

/** Available immediately when the browser is unloading the page. */
export function cachedBrowserCsrfToken(): string | null {
  return cachedNextCsrfToken;
}
let nextCsrfInflight: Promise<string> | null = null;
let cachedNestCsrfToken: string | null = null;
let nestCsrfInflight: Promise<string> | null = null;

export function clearBrowserCsrfCache(): void {
  cachedNextCsrfToken = null;
  nextCsrfInflight = null;
  cachedNestCsrfToken = null;
  nestCsrfInflight = null;
}

/**
 * CSRF for Next Route Handlers (`/api/owner/*`) — minted on Vercel with web CSRF_SECRET.
 * Do not reuse Nest-minted tokens here when secrets diverge.
 */
export async function fetchBrowserCsrfToken(force = false): Promise<string> {
  return getNextCsrfToken(force);
}

async function getNextCsrfToken(force = false): Promise<string> {
  if (!force && cachedNextCsrfToken) return cachedNextCsrfToken;
  if (!force && nextCsrfInflight) return nextCsrfInflight;
  nextCsrfInflight = (async () => {
    const attempt = async (dropStaleProduct = false): Promise<string> => {
      if (dropStaleProduct) {
        cachedNextCsrfToken = null;
        try {
          const { clearProductSession, readActiveAu } = await import(
            '@/lib/identity/window-session'
          );
          clearProductSession(readActiveAu());
        } catch {
          /* ignore */
        }
      }
      // Bind cookie to this tab's ?au= before minting CSRF — shared cookie otherwise
      // signs the write as the account active in another tab.
      let cookieOnlyCsrf = dropStaleProduct;
      try {
        const { claimProductSessionForActiveAu } = await import('@/lib/identity/client');
        const claimed = await claimProductSessionForActiveAu();
        if (!claimed.ok) {
          // Do not hard-block public pay/checkout: drop poisoned tab JWT and mint against cookie.
          const { clearProductSession, readActiveAu } = await import(
            '@/lib/identity/window-session'
          );
          clearProductSession(readActiveAu());
          cachedNextCsrfToken = null;
          cookieOnlyCsrf = true;
        }
      } catch {
        cookieOnlyCsrf = true;
      }
      const { tabBoundAuthHeaders, captureProductSession, readActiveAu, boundProductCsrfToken } =
        await import('@/lib/identity/window-session');
      // Never reuse a cached product CSRF after we just dropped a stale JWT.
      const cachedCsrf =
        !cookieOnlyCsrf && !dropStaleProduct && !force ? boundProductCsrfToken() : '';
      if (cachedCsrf) {
        cachedNextCsrfToken = cachedCsrf;
        return cachedCsrf;
      }
      let response: Response;
      try {
        // Hobby cold starts often exceed 12s; keep aligned with Nest CSRF budget.
        response = await fetch('/api/auth/csrf', {
          credentials: 'same-origin',
          headers: cookieOnlyCsrf
            ? { accept: 'application/json' }
            : tabBoundAuthHeaders({ accept: 'application/json' }),
          signal: AbortSignal.timeout(40_000),
          cache: 'no-store',
        });
      } catch (error) {
        const timedOut =
          (error instanceof DOMException && error.name === 'TimeoutError') ||
          (error instanceof Error && /abort|timeout/i.test(error.message));
        throw new ApiError(
          0,
          timedOut ? 'csrf_timeout' : 'network_error',
          timedOut
            ? 'رمز الحماية تأخر (إقلاع الخادم) — انتظر لحظات ثم أعد المحاولة.'
            : 'تعذر إنشاء رمز الحماية. حدّث الصفحة أو سجّل الدخول مجدداً.',
        );
      }
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { code?: string; message?: string; messageAr?: string };
        } | null;
        throw new ApiError(
          response.status,
          payload?.error?.code ?? 'csrf_unavailable',
          payload?.error?.messageAr ??
            payload?.error?.message ??
            'تعذر إنشاء طلب آمن. سجّل الخروج وادخل مجدداً ثم أعد المحاولة.',
        );
      }
      const payload = (await response.json()) as { token?: string };
      if (!payload.token || payload.token.length < 16) {
        throw new ApiError(500, 'csrf_unavailable', 'تعذر إنشاء رمز الحماية.');
      }
      cachedNextCsrfToken = payload.token;
      captureProductSession(readActiveAu(), null, payload.token);
      return payload.token;
    };
    try {
      return await attempt(false);
    } catch (error) {
      // Stale tab product JWT → clear and mint against cookie / fresh rebind once.
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        (error.code === 'unauthorized' ||
          error.code === 'account_mismatch' ||
          /تسجيل الدخول|sign in|unauthorized/i.test(`${error.code} ${error.message}`))
      ) {
        return attempt(true);
      }
      // One retry after a cold-start miss / blip before surfacing to the desk.
      if (
        error instanceof ApiError &&
        (error.code === 'network_error' || error.code === 'csrf_timeout')
      ) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        return attempt(false);
      }
      throw error;
    }
  })();
  try {
    return await nextCsrfInflight;
  } finally {
    nextCsrfInflight = null;
  }
}

/** CSRF for Nest mutations via BFF — minted by Nest `/v1/auth/csrf` (Render CSRF_SECRET). */
async function getNestCsrfToken(force = false): Promise<string> {
  if (!force && cachedNestCsrfToken) return cachedNestCsrfToken;
  if (!force && nestCsrfInflight) return nestCsrfInflight;
  nestCsrfInflight = (async () => {
    let csrfResponse: Response;
    try {
      csrfResponse = await fetch(browserApiPath('/v1/auth/csrf'), {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(40_000),
        cache: 'no-store',
      });
    } catch (error) {
      const aborted =
        (error instanceof DOMException && error.name === 'TimeoutError') ||
        (error instanceof Error && /abort|timeout|failed to fetch/i.test(error.message));
      throw new ApiError(
        0,
        aborted ? 'api_unreachable' : 'network_error',
        aborted
          ? 'الخادم يستيقظ أو بطيء — انتظر 20 ثانية ثم أعد المحاولة.'
          : 'تعذر إنشاء رمز الحماية. حدّث الصفحة أو سجّل الدخول مجدداً.',
      );
    }
    if (!csrfResponse.ok) {
      const payload = (await csrfResponse.json().catch(() => null)) as {
        error?: { code?: string; message?: string; messageAr?: string };
      } | null;
      const arMessage =
        payload?.error?.messageAr ??
        (csrfResponse.status === 502 || payload?.error?.code === 'api_unreachable'
          ? 'خادم Nest غير متاح حالياً (Render). افتح لوحة Render وأعد تشغيل/نشر الخدمة، ثم تحقق من /health/ready.'
          : 'تعذر إنشاء طلب آمن. سجّل الخروج وادخل مجدداً ثم أعد المحاولة.');
      throw new ApiError(
        csrfResponse.status,
        payload?.error?.code ?? 'csrf_unavailable',
        arMessage,
      );
    }
    const csrf = (await csrfResponse.json()) as { token: string };
    cachedNestCsrfToken = csrf.token;
    // Nest Set-Cookie overwrites bhd_r_csrf — drop Next cache so owner writes remint next.
    cachedNextCsrfToken = null;
    return csrf.token;
  })();
  try {
    return await nestCsrfInflight;
  } finally {
    nestCsrfInflight = null;
  }
}

async function browserMutationOnce<T>(
  path: string,
  init: RequestInit,
  csrfToken: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(browserApiPath(path), {
      ...init,
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
        'idempotency-key': crypto.randomUUID(),
        ...init.headers,
      },
      signal: init.signal ?? AbortSignal.timeout(45_000),
    });
  } catch (error) {
    const aborted =
      (error instanceof DOMException && error.name === 'TimeoutError') ||
      (error instanceof Error && /abort|timeout|failed to fetch/i.test(error.message));
    throw new ApiError(
      0,
      aborted ? 'api_unreachable' : 'network_error',
      aborted
        ? 'انتهت مهلة الاتصال بالخادم — انتظر قليلاً ثم أعد حفظ الملحق.'
        : 'تعذر إكمال الطلب — تحقق من الشبكة ثم أعد المحاولة.',
    );
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: {
        code?: string;
        message?: string | string[];
        messageAr?: string;
        requestId?: string;
        details?: unknown;
      };
    } | null;
    const rawMessage = payload?.error?.message;
    const messageEn = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage;
    const detailIssues =
      payload?.error?.details &&
      typeof payload.error.details === 'object' &&
      payload.error.details &&
      'issues' in payload.error.details &&
      Array.isArray((payload.error.details as { issues?: unknown }).issues)
        ? (
            (payload.error.details as { issues: Array<{ path?: string; message?: string }> })
              .issues ?? []
          )
            .slice(0, 4)
            .map((issue) => issue.path || issue.message)
            .filter(Boolean)
            .join(' · ')
        : '';
    const csrfish =
      /csrf/i.test(`${payload?.error?.code ?? ''} ${messageEn ?? ''}`) ||
      payload?.error?.code === 'csrf_rejected';
    throw new ApiError(
      response.status,
      payload?.error?.code ?? (csrfish ? 'csrf_rejected' : 'api_error'),
      payload?.error?.messageAr ??
        (csrfish
          ? 'رمز الحماية مرفوض — حدّث الصفحة وأعد المحاولة'
          : detailIssues
            ? `تعذر التحقق من البيانات: ${detailIssues}`
            : messageEn && messageEn !== 'Request failed'
              ? messageEn
              : 'تعذر إكمال الطلب. أعد المحاولة أو تحقق من Nest.'),
      payload?.error?.requestId,
      payload?.error?.details,
    );
  }
  if (response.status === 204) {
    const { publishLocalLiveChange } = await import('@/lib/live-sync-client');
    publishLocalLiveChange();
    return undefined as T;
  }
  const payload = (await response.json()) as T;
  const { publishLocalLiveChange } = await import('@/lib/live-sync-client');
  publishLocalLiveChange();
  return payload;
}

/** Authenticated GET via same-origin BFF → Nest. */
export async function browserGet<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(browserApiPath(path), {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new ApiError(0, 'network_error', 'تعذر تحميل البيانات — تحقق من الاتصال.');
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string;
      error?: { message?: string; messageAr?: string; code?: string };
    } | null;
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'request_failed',
      payload?.error?.messageAr ?? payload?.error?.message ?? payload?.message ?? 'Request failed',
    );
  }
  return response.json() as Promise<T>;
}

export async function browserMutation<T>(path: string, init: RequestInit): Promise<T> {
  const token = await getNestCsrfToken();
  try {
    return await browserMutationOnce<T>(path, init, token);
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 403 &&
      /csrf/i.test(`${error.code} ${error.message}`)
    ) {
      clearBrowserCsrfCache();
      const fresh = await getNestCsrfToken(true);
      return browserMutationOnce<T>(path, init, fresh);
    }
    throw error;
  }
}

/**
 * Mutations against Next Route Handlers (`/api/owner/*`, `/api/public/*`, `/api/translate`).
 * Uses Vercel-minted CSRF — never Nest tokens (secrets diverge on Render).
 */
export async function browserNextMutation<T>(path: string, init: RequestInit): Promise<T> {
  if (!path.startsWith('/api/')) {
    throw new Error('Next mutation path must begin with /api/');
  }
  const run = async (csrfToken: string): Promise<T> => {
    let response: Response;
    try {
      const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
      const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
      response = await fetch(path, {
        ...init,
        credentials: 'same-origin',
        headers: tabBoundAuthHeaders({
          accept: 'application/json',
          // Let the browser set multipart boundary for FormData uploads.
          ...(isFormData ? {} : { 'content-type': 'application/json' }),
          'x-csrf-token': csrfToken,
          'idempotency-key': crypto.randomUUID(),
          ...Object.fromEntries(new Headers(init.headers).entries()),
        }),
        signal: init.signal ?? AbortSignal.timeout(45_000),
      });
    } catch (error) {
      const timedOut =
        (error instanceof DOMException && error.name === 'TimeoutError') ||
        (error instanceof Error && /abort|timeout/i.test(error.message));
      throw new ApiError(
        0,
        timedOut ? 'api_unreachable' : 'network_error',
        timedOut
          ? 'انتهت مهلة الطلب قبل اكتماله — أعد المحاولة بعد لحظات.'
          : 'تعذر إكمال الطلب. تحقق من الشبكة ثم أعد المحاولة.',
      );
    }
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { code?: string; message?: string; messageAr?: string; requestId?: string };
      } | null;
      const csrfish =
        /csrf/i.test(`${payload?.error?.code ?? ''} ${payload?.error?.message ?? ''}`) ||
        payload?.error?.code === 'csrf_rejected';
      throw new ApiError(
        response.status,
        payload?.error?.code ?? (csrfish ? 'csrf_rejected' : 'api_error'),
        payload?.error?.messageAr ??
          (csrfish
            ? 'رمز الحماية مرفوض — حدّث الصفحة وأعد المحاولة'
            : (payload?.error?.message ?? 'تعذر إكمال الطلب.')),
        payload?.error?.requestId,
      );
    }
    if (response.status === 204) {
      const { publishLocalLiveChange } = await import('@/lib/live-sync-client');
      publishLocalLiveChange();
      return undefined as T;
    }
    const payload = (await response.json()) as T;
    // Translating or assisting with text does not change any stored portal data.
    if (
      /^\/api\/(?:tenant|owner)\/notes\/(?:translate|assist)$/.test(path) ||
      /^\/api\/(?:tenant|owner)\/maintenance-workflow\/[^/]+\/(?:translate|tracking)$/.test(path) ||
      /^\/api\/portal\/task-workflow\/[^/]+\/(?:translate|assist)$/.test(path)
    )
      return payload;
    const { publishLocalLiveChange } = await import('@/lib/live-sync-client');
    publishLocalLiveChange();
    return payload;
  };

  // Prefer a warmed token; force-refresh after CSRF rejection or a stale tab product JWT.
  const token = await getNextCsrfToken(false);
  try {
    return await run(token);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const csrfish =
      error.status === 403 && /csrf/i.test(`${error.code} ${error.message}`);
    const sessionStale =
      error.status === 401 &&
      (error.code === 'unauthorized' ||
        error.code === 'account_mismatch' ||
        /تسجيل الدخول|sign in|account_mismatch|unauthorized/i.test(
          `${error.code} ${error.message}`,
        ));
    if (!csrfish && !sessionStale) throw error;
    clearBrowserCsrfCache();
    if (sessionStale) {
      try {
        const { clearProductSession, readActiveAu } = await import(
          '@/lib/identity/window-session'
        );
        clearProductSession(readActiveAu());
      } catch {
        /* ignore */
      }
    }
    return run(await getNextCsrfToken(true));
  }
}

/** Authenticated Next POST that returns a file blob (Excel / PDF). */
export async function browserNextDownload(
  path: string,
  body: unknown,
): Promise<{ blob: Blob; filename: string }> {
  if (!path.startsWith('/api/')) {
    throw new Error('Next download path must begin with /api/');
  }
  const run = async (csrfToken: string): Promise<{ blob: Blob; filename: string }> => {
    const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
    const response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: tabBoundAuthHeaders({
        accept: '*/*',
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
        'idempotency-key': crypto.randomUUID(),
      }),
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { code?: string; message?: string; messageAr?: string };
      } | null;
      throw new ApiError(
        response.status,
        payload?.error?.code ?? 'download_failed',
        payload?.error?.messageAr ?? payload?.error?.message ?? 'تعذر تنزيل الملف.',
      );
    }
    const disposition = response.headers.get('content-disposition') ?? '';
    const matched = /filename="([^"]+)"/.exec(disposition);
    return { blob: await response.blob(), filename: matched?.[1] ?? 'download' };
  };
  const token = await getNextCsrfToken(false);
  try {
    return await run(token);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const csrfish = error.status === 403 && /csrf/i.test(`${error.code} ${error.message}`);
    if (!csrfish) throw error;
    clearBrowserCsrfCache();
    return run(await getNextCsrfToken(true));
  }
}

/** PUT file to Nest media ingress (same-origin rewrite first, absolute Nest URL fallback). */
export async function browserMediaPut(
  intent: { uploadUrl: string; uploadPath?: string; requiredHeaders?: Record<string, string> },
  file: File,
): Promise<void> {
  const headers = Object.fromEntries(
    Object.entries(intent.requiredHeaders ?? {}).filter(
      ([name]) => name.toLowerCase() !== 'content-length',
    ),
  );
  headers['content-type'] = file.type || headers['content-type'] || 'application/octet-stream';

  const targets = [intent.uploadPath, intent.uploadUrl].filter(
    (value, index, list): value is string => Boolean(value) && list.indexOf(value) === index,
  );

  let lastError: unknown;
  for (const target of targets) {
    try {
      const uploaded = await fetch(target, {
        method: 'PUT',
        body: file,
        headers,
      });
      if (uploaded.ok) return;
      lastError = new Error(`upload_failed:${uploaded.status}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw new ApiError(0, 'upload_network_error', networkFailureMessage(lastError));
}

export async function browserPublicMutation<T>(
  path: string,
  body: unknown,
  options?: { idempotencyKey?: string },
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(browserApiPath(path), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'idempotency-key': options?.idempotencyKey ?? crypto.randomUUID(),
        'x-requested-with': 'BHD-R',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new ApiError(
      0,
      'network_error',
      'تعذر إكمال الحجز — خادم Nest لا يستجيب. انتظر قليلاً ثم أعد المحاولة.',
    );
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as PublicApiErrorPayload | null;
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'api_error',
      publicApiErrorMessage(payload, 'تعذر إكمال الحجز. أعد المحاولة.'),
      payload?.error?.requestId,
    );
  }
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(502, 'invalid_json', 'رد غير صالح من خادم الحجز. أعد تحميل الصفحة.');
  }
}

export async function browserPublicGet<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(browserApiPath(path), {
      method: 'GET',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'x-requested-with': 'BHD-R',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new ApiError(
      0,
      'network_error',
      'تعذر تحميل بيانات الإقامة — تحقق من الاتصال ثم حدّث الصفحة.',
    );
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as PublicApiErrorPayload | null;
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'api_error',
      publicApiErrorMessage(payload, 'تعذر تحميل بيانات الإقامة.'),
      payload?.error?.requestId,
    );
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(502, 'invalid_json', 'رد غير صالح من خادم الحجز. أعد تحميل الصفحة.');
  }
}

type StayBookingErrorPayload = {
  error?: { code?: string; message?: string; messageAr?: string; requestId?: string };
};

/** Public stay booking reads/writes on Vercel + Neon (no Render Nest). */
export async function browserStayBookingGet<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/public/stays${path}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new ApiError(
      0,
      'network_error',
      'تعذر تحميل بيانات الإقامة — تحقق من الاتصال ثم حدّث الصفحة.',
    );
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as StayBookingErrorPayload | null;
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'api_error',
      payload?.error?.messageAr ?? payload?.error?.message ?? 'تعذر تحميل بيانات الإقامة.',
    );
  }
  return response.json() as Promise<T>;
}

export async function browserStayBookingMutation<T>(
  path: string,
  body: unknown,
  options?: { idempotencyKey?: string },
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/public/stays${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'idempotency-key': options?.idempotencyKey ?? crypto.randomUUID(),
        'x-requested-with': 'BHD-R',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new ApiError(0, 'network_error', 'تعذر إكمال الحجز — تحقق من الاتصال ثم أعد المحاولة.');
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as StayBookingErrorPayload | null;
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'api_error',
      payload?.error?.messageAr ?? payload?.error?.message ?? 'تعذر إكمال الحجز.',
    );
  }
  return response.json() as Promise<T>;
}

/** Run async work over items with a fixed concurrency limit. */
export async function mapWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  if (!items.length) return;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (true) {
        const index = next++;
        if (index >= items.length) return;
        await worker(items[index]!, index);
      }
    }),
  );
}
