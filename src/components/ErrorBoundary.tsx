import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App crashed:', error, info.componentStack);
  }

  handleDownloadRawStorage = () => {
    try {
      const snapshot: Record<string, unknown> = {};
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith('tramony_')) continue;
        const val = window.localStorage.getItem(key);
        try {
          snapshot[key] = val ? JSON.parse(val) : val;
        } catch {
          snapshot[key] = val;
        }
      }
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tram-on-y-recovery-snapshot.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore export errors during crash recovery
    }
  };

  handleResetCorruptedStorage = () => {
    const confirmed = window.confirm(
      'Xóa dữ liệu cục bộ bị hỏng của Trạm Ôn Y để khôi phục giao diện? Bạn nên tải bản chụp dữ liệu trước nếu cần.'
    );
    if (!confirmed) return;
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('tramony_')) keysToRemove.push(key);
      }
      for (const key of keysToRemove) {
        window.localStorage.removeItem(key);
      }
      window.sessionStorage.clear();
    } catch {
      // Ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-dvh flex items-center justify-center p-6 bg-[var(--color-canvas)] text-[var(--color-ink)]">
        <div className="max-w-md rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-[var(--color-ink)]">
            Trạm Ôn Y gặp sự cố hiển thị
          </h1>
          <p className="text-sm text-[var(--color-ink-muted)] leading-relaxed">
            Dữ liệu ôn thi của bạn vẫn còn trong trình duyệt. Hãy thử tải lại trang; nếu lỗi lặp lại
            do dữ liệu lưu bị hỏng, bạn có thể tải bản chụp dữ liệu rồi đặt lại bộ nhớ ứng dụng.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[var(--color-rose-med)] hover:bg-[var(--color-rose-med-hover)] text-white text-sm font-semibold transition-colors"
            >
              Tải lại trang
            </button>
            <button
              type="button"
              onClick={this.handleDownloadRawStorage}
              className="px-3.5 py-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] text-xs font-semibold transition-colors"
            >
              Tải bản chụp dữ liệu
            </button>
            <button
              type="button"
              onClick={this.handleResetCorruptedStorage}
              className="px-3.5 py-2 rounded-lg border border-[var(--color-rose-med)]/40 bg-[var(--color-rose-tint)] text-[var(--color-rose-med)] hover:opacity-90 text-xs font-semibold transition-colors"
            >
              Đặt lại dữ liệu hỏng
            </button>
          </div>
        </div>
      </div>
    );
  }
}
