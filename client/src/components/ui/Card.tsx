import React from 'react';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PAD: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export function Card({
  padding = 'md',
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={`rounded-2xl border-[1.5px] border-[#B69BC0] bg-white ring-1 ring-[#3E0049]/[0.08] shadow-[0_8px_24px_rgba(41,0,49,0.09),0_2px_6px_rgba(41,0,49,0.06)] ${PAD[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
