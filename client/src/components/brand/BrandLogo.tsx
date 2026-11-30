import React from 'react';
import logoMentoriaElo from '../../assets/logo-mentoria-elo.webp';

interface BrandLogoProps {
  variant?: 'transparent' | 'solid';
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'h-7 w-auto max-w-[130px]',
  sm: 'h-9 sm:h-10 w-auto max-w-[170px] sm:max-w-[200px]',
  md: 'h-11 w-auto max-w-[210px]',
  lg: 'h-14 w-auto max-w-[250px]',
  xl: 'h-16 sm:h-20 w-auto max-w-[280px]',
};

export function BrandLogo({
  variant = 'transparent',
  size = 'md',
  className = '',
}: BrandLogoProps) {
  return (
    <img
      src={logoMentoriaElo}
      alt="Mentoria ELO — Camila Machado"
      className={`object-contain select-none ${SIZE_CLASSES[size]} ${
        variant === 'solid'
          ? 'rounded-xl border border-[#D4C4D8] bg-white px-2.5 py-1.5 shadow-xs'
          : ''
      } ${className}`}
    />
  );
}
