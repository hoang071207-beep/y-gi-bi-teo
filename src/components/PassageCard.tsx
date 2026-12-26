import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react';
import { MathText } from './MathText';

interface PassageCardProps {
  passage: string;
  title?: string;
  defaultExpanded?: boolean;
  compact?: boolean;
  className?: string;
}

export const PassageCard: React.FC<PassageCardProps> = ({
  passage,
  title,
  defaultExpanded = true,
  compact = false,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div
      className={`rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)]/75 ${className}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className={`flex w-full items-center justify-between gap-2 text-left transition-colors hover:bg-[var(--color-surface-soft)] ${
          compact ? 'rounded-xl px-3 py-2 text-xs' : 'rounded-xl px-4 py-2.5 text-xs sm:text-sm'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2 font-semibold text-[var(--color-ink)]">
          <BookOpen
            className="h-3.5 w-3.5 shrink-0 text-[var(--color-rose-med)]"
            aria-hidden="true"
          />
          <span className="truncate">
            {title?.trim() || 'Đoạn văn / Ngữ liệu đọc hiểu'}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--color-rose-med)]">
          <span>{expanded ? 'Thu gọn' : 'Xem đoạn văn'}</span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </span>
      </button>

      {expanded && (
        <div
          className={`border-t border-[var(--color-border-warm)]/80 overflow-y-auto whitespace-pre-line break-words leading-relaxed text-[var(--color-ink)] ${
            compact
              ? 'max-h-52 px-3 py-2.5 text-xs'
              : 'max-h-72 px-4 py-3.5 text-sm sm:max-h-80'
          }`}
        >
          <MathText text={passage} />
        </div>
      )}
    </div>
  );
};
