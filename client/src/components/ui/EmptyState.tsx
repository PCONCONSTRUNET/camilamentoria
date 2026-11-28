import React from 'react';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#DDD3C8] bg-white/75 px-6 py-10 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4ECF6] text-[#3E0049]">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-[#1F1722]">{title}</h3>
      <p className="mt-1 max-w-sm text-sm leading-relaxed text-[#665B69]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
