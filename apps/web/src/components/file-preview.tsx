'use client';

import { useEffect, useRef, useState, type ReactNode, type WheelEvent } from 'react';
import { ModalPortal } from './modal-portal';

export type PreviewFile = {
  href: string;
  label: string;
  /** Extra facts under the title (cheque number, amount, bank…). */
  details?: ReactNode;
  /** Approve / reject / custom actions in the header. */
  actions?: ReactNode;
};

type Loaded = { url: string; mime: string };

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;

function clampZoom(value: number) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
}

/**
 * Shows an uploaded file over the page instead of a new tab. Images load straight into an
 * <img> (reusing a thumbnail already on the page); anything else — a PDF — is fetched once and
 * shown from a local blob URL, since the file routes forbid framing.
 */
export function FilePreviewDialog({
  file,
  ar,
  onClose,
  zIndex,
}: {
  file: PreviewFile;
  ar: boolean;
  onClose: () => void;
  /** Raise the preview above another modal, such as cheque matching. */
  zIndex?: number;
}) {
  const [asImage, setAsImage] = useState(true);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const clickTimer = useRef(0);

  useEffect(() => {
    setAsImage(true);
    setZoom(1);
    setFullscreen(false);
    return () => window.clearTimeout(clickTimer.current);
  }, [file.href]);

  useEffect(() => {
    if (asImage) return;
    const controller = new AbortController();
    let url: string | null = null;
    setLoaded(null);
    setFailed(false);
    fetch(file.href, { credentials: 'same-origin', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('file_unavailable');
        const blob = await response.blob();
        url = URL.createObjectURL(blob);
        setLoaded({ url, mime: blob.type });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file.href, asImage]);

  const image = loaded?.mime.startsWith('image/');
  const pdf = loaded?.mime === 'application/pdf';
  const canZoom = asImage || Boolean(image);
  const imageSrc = asImage ? file.href : (loaded?.url ?? file.href);
  const enlarged = zoom !== 1 || fullscreen;

  function changeZoom(delta: number) {
    setZoom((current) => clampZoom(current + delta));
  }

  function zoomIn() {
    setZoom((current) => clampZoom(current === 1 ? 1.5 : current + ZOOM_STEP));
  }

  function zoomOut() {
    if (fullscreen && zoom <= 1) {
      setFullscreen(false);
      setZoom(1);
      return;
    }
    changeZoom(-ZOOM_STEP);
  }

  function resetView() {
    setZoom(1);
    setFullscreen(false);
  }

  function onImageClick() {
    window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      if (enlarged) resetView();
      else zoomIn();
    }, 180);
  }

  function onImageDoubleClick() {
    window.clearTimeout(clickTimer.current);
    setFullscreen(true);
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomIn();
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomOut();
      } else if (event.key === '0') {
        event.preventDefault();
        resetView();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen, zoom]);

  function onWheel(event: WheelEvent<HTMLDivElement>) {
    if (!canZoom) return;
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    changeZoom(event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
  }

  return (
    <ModalPortal
      onClose={() => {
        if (fullscreen) {
          setFullscreen(false);
          return;
        }
        onClose();
      }}
    >
      <div
        className={`file-preview${fullscreen ? ' is-fullscreen' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={file.label}
        dir={ar ? 'rtl' : 'ltr'}
        style={zIndex ? { zIndex } : undefined}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div className="file-preview__panel">
          <header className="file-preview__bar">
            <div className="file-preview__heading">
              <strong>{file.label}</strong>
              {file.details && !fullscreen ? (
                <div className="file-preview__details">{file.details}</div>
              ) : null}
            </div>
            <div className="file-preview__actions">
              {file.actions ? <div className="file-preview__toolbar-row">{file.actions}</div> : null}
              <div className="file-preview__toolbar-row">
                {canZoom ? (
                  <div
                    className="file-preview__zoom"
                    role="group"
                    aria-label={ar ? 'تكبير المستند' : 'Zoom document'}
                  >
                    <button
                      type="button"
                      className="file-preview__button"
                      disabled={!enlarged && zoom <= ZOOM_MIN}
                      onClick={zoomOut}
                    >
                      {ar ? 'تصغير' : 'Zoom out'}
                    </button>
                    <span className="file-preview__zoom-level" aria-live="polite">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      className="file-preview__button"
                      disabled={zoom >= ZOOM_MAX}
                      onClick={zoomIn}
                    >
                      {ar ? 'تكبير' : 'Zoom in'}
                    </button>
                    <button
                      type="button"
                      className="file-preview__button"
                      disabled={!enlarged}
                      onClick={resetView}
                    >
                      {ar ? 'الحجم الأصلي' : 'Reset zoom'}
                    </button>
                  </div>
                ) : null}
                <div className="file-preview__group file-preview__group--tools">
                  <button
                    type="button"
                    className="file-preview__button"
                    onClick={() => setFullscreen((current) => !current)}
                  >
                    {fullscreen
                      ? ar
                        ? 'إنهاء العرض الكامل'
                        : 'Exit full screen'
                      : ar
                        ? 'عرض بعرض الشاشة'
                        : 'Fit to screen width'}
                  </button>
                  {asImage || loaded ? (
                    <a
                      className="file-preview__button"
                      href={asImage ? file.href : (loaded?.url ?? file.href)}
                      download={file.label}
                    >
                      {ar ? 'تنزيل' : 'Download'}
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="file-preview__button file-preview__button--close"
                    onClick={onClose}
                    autoFocus
                  >
                    {ar ? 'إغلاق' : 'Close'}
                  </button>
                </div>
              </div>
            </div>
          </header>
          <div
            className={`file-preview__body${zoom !== 1 ? ' is-zoomed' : ''}${enlarged ? ' is-enlarged' : ''}`}
            style={{ ['--preview-zoom' as string]: String(zoom) }}
            onWheel={onWheel}
          >
            {asImage ? (
              <div className="file-preview__scaler">
                <img
                  src={imageSrc}
                  alt={file.label}
                  onError={() => setAsImage(false)}
                  onClick={onImageClick}
                  onDoubleClick={onImageDoubleClick}
                />
              </div>
            ) : failed ? (
              <p className="file-preview__note">
                {ar
                  ? 'تعذّر تحميل الملف، أعد المحاولة.'
                  : 'The file could not be loaded; try again.'}
              </p>
            ) : !loaded ? (
              <p className="file-preview__note" role="status">
                {ar ? 'جارٍ تحميل الملف…' : 'Loading the file…'}
              </p>
            ) : image ? (
              <div className="file-preview__scaler">
                <img
                  src={loaded.url}
                  alt={file.label}
                  onClick={onImageClick}
                  onDoubleClick={onImageDoubleClick}
                />
              </div>
            ) : pdf ? (
              <iframe src={loaded.url} title={file.label} />
            ) : (
              <p className="file-preview__note">
                {ar
                  ? 'لا يمكن معاينة هذا النوع من الملفات هنا؛ استخدم زر التنزيل.'
                  : 'This file type cannot be previewed here; use Download.'}
              </p>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
