import React from 'react';

export function SkeletonBox({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`skeleton-shimmer rounded-xl ${className}`}
    />
  );
}

export type PageSkeletonVariant = 'dashboard' | 'list' | 'cards' | 'detail' | 'plans';

export function PageSkeleton({
  variant = 'list',
  className = '',
}: {
  variant?: PageSkeletonVariant;
  className?: string;
}) {
  if (variant === 'dashboard') {
    return (
      <div className={`space-y-4 ${className}`} aria-busy="true" aria-label="Carregando painel">
        <div className="rounded-2xl border border-[#E8E1D9] bg-white p-5 space-y-3">
          <SkeletonBox className="h-6 w-44" />
          <SkeletonBox className="h-3.5 w-72 max-w-full" />
          <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5 space-y-2">
                <SkeletonBox className="h-3 w-20" />
                <SkeletonBox className="h-6 w-24" />
                <SkeletonBox className="h-2.5 w-16" />
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="rounded-2xl border border-[#E8E1D9] bg-white p-5 space-y-4 lg:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <SkeletonBox className="h-5 w-40" />
              <SkeletonBox className="h-8 w-24 rounded-full" />
            </div>
            <SkeletonBox className="h-48 w-full rounded-2xl" />
          </div>
          <div className="rounded-2xl border border-[#E8E1D9] bg-white p-5 space-y-3 lg:col-span-5">
            <SkeletonBox className="h-5 w-36" />
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 rounded-xl border border-[#EFEAE4] p-3">
                <SkeletonBox className="h-10 w-10 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <SkeletonBox className="h-3.5 w-3/4" />
                  <SkeletonBox className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'detail') {
    return (
      <div className={`space-y-4 ${className}`} aria-busy="true" aria-label="Carregando detalhes">
        <div className="rounded-3xl border border-[#E8E1D9] bg-white p-5 space-y-4">
          <div className="flex items-center gap-3.5">
            <SkeletonBox className="h-14 w-14 shrink-0 rounded-2xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonBox className="h-5 w-48 max-w-full" />
              <SkeletonBox className="h-3.5 w-64 max-w-full" />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <SkeletonBox className="h-7 w-24 rounded-full" />
            <SkeletonBox className="h-7 w-28 rounded-full" />
          </div>
        </div>
        <div className="rounded-2xl border border-[#E8E1D9] bg-white p-5 space-y-3">
          <SkeletonBox className="h-5 w-40" />
          <SkeletonBox className="h-24 w-full rounded-2xl" />
          <div className="grid grid-cols-2 gap-3">
            <SkeletonBox className="h-11 w-full" />
            <SkeletonBox className="h-11 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'cards' || variant === 'plans') {
    return (
      <div
        className={`grid gap-4 ${variant === 'plans' ? 'md:grid-cols-2' : 'sm:grid-cols-2'} ${className}`}
        aria-busy="true"
        aria-label="Carregando cards"
      >
        {[1, 2, 3, 4].slice(0, variant === 'plans' ? 2 : 4).map((i) => (
          <div key={i} className="rounded-2xl border border-[#E8E1D9] bg-white p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <SkeletonBox className="h-5 w-36" />
              <SkeletonBox className="h-6 w-20 rounded-full" />
            </div>
            <SkeletonBox className="h-3.5 w-4/5" />
            <SkeletonBox className="h-3.5 w-2/3" />
            <SkeletonBox className="h-10 w-full rounded-xl" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className}`} aria-busy="true" aria-label="Carregando lista">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="rounded-2xl border border-[#E8E1D9] bg-white p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <SkeletonBox className="h-10 w-10 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <SkeletonBox className="h-4 w-48 max-w-full" />
                <SkeletonBox className="h-3 w-32 max-w-full" />
              </div>
            </div>
            <SkeletonBox className="h-6 w-20 shrink-0 rounded-full" />
          </div>
          <SkeletonBox className="h-3 w-5/6" />
        </div>
      ))}
    </div>
  );
}
