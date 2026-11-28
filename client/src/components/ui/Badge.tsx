import React from 'react';

type Tone = 'neutral' | 'plum' | 'gold' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = {
  neutral: 'bg-[#F3EFEA] text-[#564D58] border-[#E6DFD6]',
  plum: 'bg-[#F4ECF6] text-[#3E0049] border-[#E3D0E8]',
  gold: 'bg-[#FBF4E3] text-[#9A6306] border-[#F0DCAD]',
  success: 'bg-[#ECF7F1] text-[#1C6445] border-[#C6E6D4]',
  warning: 'bg-[#FEF6E6] text-[#945D06] border-[#F4DBAB]',
  danger: 'bg-[#FDF0F2] text-[#942435] border-[#F2CAD0]',
};

export function Badge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-tight ${TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
