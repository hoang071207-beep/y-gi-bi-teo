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

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--color-canvas)] text-[var(--color-ink)]">
        <div className="max-w-md text-center space-y-4">
          <h1 className="text-xl font-bold">Trạm Ôn Y gặp sự cố hiển thị</h1>
          <p className="text-sm opacity-80">
            Dữ liệu ôn thi của bạn vẫn còn nguyên trong trình duyệt. Hãy tải lại trang; nếu lỗi lặp lại,
            hãy nhập lại tệp sao lưu (.json) hợp lệ.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold"
          >
            Tải lại trang
          </button>
        </div>
      </div>
    );
  }
}
