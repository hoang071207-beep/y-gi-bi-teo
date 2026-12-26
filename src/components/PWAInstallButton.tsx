import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIOSGuide]);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
      >
        <Download className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
        <span>Cài app lên màn hình chính</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
        >
          <Smartphone className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
          <span>Thêm vào màn hình iPhone</span>
        </button>

        {showIOSGuide &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-pwa-title"
              onClick={() => setShowIOSGuide(false)}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6"
              >
                <h3
                  id="ios-pwa-title"
                  className="font-display text-lg font-semibold text-[var(--color-ink)]"
                >
                  Cài Trạm Ôn Y lên màn hình chính iPhone
                </h3>
                <ol className="mt-3 space-y-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
                  <li>
                    1. Bấm biểu tượng <Share className="inline h-4 w-4 text-[var(--color-rose-med)]" aria-hidden="true" />{' '}
                    <strong>Chia sẻ (Share)</strong> ở thanh dưới trình duyệt Safari.
                  </li>
                  <li>
                    2. Kéo xuống và chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.
                  </li>
                  <li>
                    3. Bấm <strong>Thêm</strong> để mở app toàn màn hình và ôn ngoại tuyến bất kỳ lúc nào.
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-5 w-full rounded-lg bg-[var(--color-rose-med)] py-2.5 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)]"
                >
                  Đã hiểu
                </button>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  return null;
};
