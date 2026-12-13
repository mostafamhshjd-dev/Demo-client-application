import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: '',
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const err = error instanceof Error ? error : new Error(String(error));
    return {
      hasError: true,
      errorMessage: err.message || 'خطأ غير متوقع في عرض التطبيق',
      errorStack: err.stack || '',
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Application render error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetAndReload = () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && key.startsWith('webstack_client_') && key !== 'webstack_client_tenant') {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#0b1326] text-[#dae2fd] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#131b2e] border border-white/10 p-6 shadow-2xl space-y-4 text-right">
            <div className="space-y-1.5">
              <h1 className="text-lg font-bold text-[#ffb4ab]">
                تعذر عرض التطبيق بشكل مؤقت
              </h1>
              <p className="text-xs text-[#c2c6d4] leading-relaxed">
                حدث خطأ غير متوقع أثناء تحميل الواجهة. يمكنك إعادة تحميل الصفحة أو إعادة ضبط الجلسة لحل المشكلة فوراً.
              </p>
            </div>

            {this.state.errorMessage && (
              <div
                dir="ltr"
                className="rounded-xl bg-[#0b1326] border border-white/10 p-3 text-left text-xs font-mono text-[#ffb4ab] break-words"
              >
                {this.state.errorMessage}
              </div>
            )}

            {this.state.errorStack && (
              <details className="rounded-xl bg-[#0b1326]/70 border border-white/10 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-[#94a3b8]">
                  عرض التفاصيل التقنية للخطأ
                </summary>
                <pre
                  dir="ltr"
                  className="mt-2 max-h-40 overflow-auto text-[11px] leading-relaxed text-[#cbd5e1] whitespace-pre-wrap break-words"
                >
                  {this.state.errorStack}
                </pre>
              </details>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleReload}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#4edea3] text-[#003824] text-xs font-bold hover:opacity-95 transition-opacity cursor-pointer"
              >
                إعادة تحميل التطبيق
              </button>
              <button
                type="button"
                onClick={this.handleResetAndReload}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#222a3d] text-[#dae2fd] text-xs font-bold hover:bg-[#2d3449] transition-colors cursor-pointer"
              >
                إعادة ضبط الجلسة
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
}
