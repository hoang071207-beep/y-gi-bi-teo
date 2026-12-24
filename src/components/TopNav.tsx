import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Moon, Plus, Settings2, Sun } from 'lucide-react';
import type { ThemeMode } from '../types/study';
import { ScrollProgressBar, SPRING_SNAPPY } from './MotionPrimitives';

export type ActiveTab = 'overview' | 'studio' | 'runner' | 'clinic' | 'flashcards';

interface TopNavProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onPrimaryCreate: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'studio', label: 'Tạo đề tự động' },
  { id: 'runner', label: 'Làm bài thi' },
  { id: 'clinic', label: 'Bệnh án lỗi sai' },
  { id: 'flashcards', label: 'Thẻ ghi nhớ' },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onSelectTab,
  onPrimaryCreate,
  theme,
  onToggleTheme,
  onOpenSettings,
}) => {
  return (
    <header className="md:sticky md:top-0 z-30 border-b border-[var(--color-border-warm)] bg-[var(--color-canvas)]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 px-4 py-3.5 sm:gap-6 sm:px-6">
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
                  <motion.span
                    layoutId="active-nav-underline"
                    transition={SPRING_SNAPPY}
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[15px] h-0.5 rounded-full bg-[var(--color-rose-med)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={SPRING_SNAPPY}
            onClick={onToggleTheme}
            aria-label={
              theme === 'dark'
                ? 'Chuyển sang giao diện sáng ấm'
                : 'Bật chế độ nền tối dịu mắt'
            }
            title={theme === 'dark' ? 'Nền sáng ấm' : 'Nền tối dịu mắt'}
            className="inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
          >
            <AnimatePresence mode="wait" initial={false}>
              {theme === 'dark' ? (
                <motion.span
                  key="sun"
                  initial={{ rotate: -90, opacity: 0, scale: 0.6 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: 90, opacity: 0, scale: 0.6 }}
                  transition={{ duration: 0.22 }}
                  className="inline-flex"
                >
                  <Sun className="h-4 w-4 text-[var(--color-amber-med)]" aria-hidden="true" />
                </motion.span>
              ) : (
                <motion.span
                  key="moon"
                  initial={{ rotate: 90, opacity: 0, scale: 0.6 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: -90, opacity: 0, scale: 0.6 }}
                  transition={{ duration: 0.22 }}
                  className="inline-flex"
                >
                  <Moon className="h-4 w-4" aria-hidden="true" />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Mở cài đặt cá nhân hóa"
            title="Cài đặt & Cá nhân hóa"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
          >
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            transition={SPRING_SNAPPY}
            onClick={onPrimaryCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-rose-med)] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-med)] sm:gap-2 sm:px-4 sm:text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sm:hidden">Tạo đề</span>
            <span className="hidden sm:inline">Tạo bài test mới</span>
          </motion.button>
        </div>
      </div>

      {/* Compact mobile navigation row */}
      <nav
        aria-label="Điều hướng di động"
        className="flex md:hidden items-center justify-between gap-1 border-t border-[var(--color-border-warm)] px-3 py-1.5 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'text-[var(--color-rose-med)]'
                  : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="active-nav-mobile-pill"
                  transition={SPRING_SNAPPY}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-md bg-[var(--color-rose-tint)]"
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </nav>
      <ScrollProgressBar />
    </header>
  );
};
