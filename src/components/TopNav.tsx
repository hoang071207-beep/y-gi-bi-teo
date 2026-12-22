import React from 'react';
import {
  BookOpen,
  ClipboardCheck,
  FilePlus2,
  Home,
  Plus,
  Stethoscope,
} from 'lucide-react';

export type ActiveTab = 'overview' | 'studio' | 'runner' | 'clinic' | 'flashcards';

interface TopNavProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onPrimaryCreate: () => void;
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  mobileLabel: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Tổng quan', mobileLabel: 'Tổng quan', Icon: Home },
  { id: 'studio', label: 'Tạo đề tự động', mobileLabel: 'Tạo đề', Icon: FilePlus2 },
  { id: 'runner', label: 'Làm bài thi', mobileLabel: 'Làm bài', Icon: ClipboardCheck },
  { id: 'clinic', label: 'Bệnh án lỗi sai', mobileLabel: 'Bệnh án', Icon: Stethoscope },
  { id: 'flashcards', label: 'Thẻ ghi nhớ', mobileLabel: 'Thẻ nhớ', Icon: BookOpen },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onSelectTab,
  onPrimaryCreate,
}) => {
  return (
    <>
      <header className="md:sticky md:top-0 z-30 border-b border-[var(--color-border-warm)] bg-[var(--color-canvas)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 px-4 py-3.5 sm:px-6 md:gap-8">
          <button
            type="button"
            onClick={() => onSelectTab('overview')}
            className="font-display text-xl font-semibold tracking-tight text-[var(--color-ink)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-med)]"
          >
            Trạm Ôn Y
          </button>

          <nav
            aria-label="Điều hướng chính"
            className="hidden md:flex items-center gap-6"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-med)] ${
                    isActive
                      ? 'text-[var(--color-rose-med)]'
                      : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-[var(--color-rose-med)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onPrimaryCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-rose-med)] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap shrink-0 sm:gap-2 sm:px-4 sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-med)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tạo bài test mới</span>
            </button>
          </div>
        </div>
      </header>

      {/* Fixed iPhone/mobile bottom navigation bar with safe-area inset */}
      <nav
        aria-label="Điều hướng di động"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--color-border-warm)] bg-[var(--color-canvas)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          const Icon = item.Icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                isActive
                  ? 'text-[var(--color-rose-med)]'
                  : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
