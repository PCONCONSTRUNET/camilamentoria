import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from './Button';

export const DEFAULT_PAGE_SIZE = 20;

export function useVisiblePagination<T>(
  items: T[],
  resetKey = '',
  pageSize = DEFAULT_PAGE_SIZE,
) {
  const [limit, setLimit] = useState(pageSize);

  useEffect(() => {
    setLimit(pageSize);
  }, [resetKey, pageSize]);

  const visibleItems = items.slice(0, limit);
  const visibleCount = visibleItems.length;
  const totalCount = items.length;
  const remainingCount = Math.max(0, totalCount - visibleCount);

  return {
    visibleItems,
    visibleCount,
    totalCount,
    remainingCount,
    hasMore: remainingCount > 0,
    showMore: () => setLimit((prev) => prev + pageSize),
    showAll: () => setLimit(totalCount),
    resetLimit: () => setLimit(pageSize),
  };
}

interface LoadMoreFooterProps {
  visibleCount: number;
  totalCount: number;
  onShowMore: () => void;
  onShowAll?: () => void;
  pageSize?: number;
  itemLabel?: string;
}

export function LoadMoreFooter({
  visibleCount,
  totalCount,
  onShowMore,
  onShowAll,
  pageSize = DEFAULT_PAGE_SIZE,
  itemLabel = 'itens',
}: LoadMoreFooterProps) {
  if (totalCount <= pageSize && visibleCount >= totalCount) {
    return null;
  }

  const remaining = Math.max(0, totalCount - visibleCount);
  const nextBatch = Math.min(pageSize, remaining);

  return (
    <div className="flex flex-col items-center justify-between gap-2.5 rounded-2xl border border-[#E8E1D9] bg-white px-4 py-3 text-xs text-[#665B69] sm:flex-row">
      <span>
        Exibindo <strong className="text-[#1F1722]">{visibleCount}</strong> de{' '}
        <strong className="text-[#1F1722]">{totalCount}</strong> {itemLabel}
      </span>
      {remaining > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={onShowMore}>
            <ChevronDown className="h-4 w-4" />
            Ver mais (+{nextBatch})
          </Button>
          {onShowAll && remaining > pageSize && (
            <button
              type="button"
              onClick={onShowAll}
              className="px-2 py-1 font-semibold text-[#3E0049] hover:underline"
            >
              Ver todos ({totalCount})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
