import React from 'react';
import { Loader2 } from 'lucide-react';

type Variant = 'primary' | 'secondary' | 'gold' | 'mercadopago' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    'bg-[#3E0049] text-white hover:bg-[#550A63] active:scale-[0.99] shadow-sm disabled:opacity-50',
  secondary:
    'border border-[#E2D0E7] bg-[#F4ECF6] text-[#3E0049] hover:bg-[#EAE0EE] active:scale-[0.99] disabled:opacity-50',
  gold:
    'bg-[#C98C0E] text-white hover:bg-[#B27B09] active:scale-[0.99] shadow-sm disabled:opacity-50',
  mercadopago:
    'bg-[#009EE3] text-white hover:bg-[#0086C3] active:scale-[0.99] shadow-sm disabled:opacity-55',
  outline:
    'border-[1.5px] border-[#CBB9CE] bg-white text-[#1F1722] hover:border-[#3E0049] hover:bg-[#FAF6FB] active:scale-[0.99] disabled:opacity-50',
  ghost:
    'bg-transparent text-[#3E0049] hover:bg-[#F4ECF6]/70 active:scale-[0.99] disabled:opacity-50',
  danger:
    'bg-[#9E2A3B] text-white hover:bg-[#82202E] active:scale-[0.99] disabled:opacity-50',
};

const SIZE_CLASSES: Record<Size, string> = {
  sm: 'min-h-[44px] px-3.5 text-sm rounded-xl',
  md: 'min-h-[46px] px-5 text-sm rounded-xl',
  lg: 'min-h-[52px] px-6 text-base rounded-2xl',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  className = '',
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-semibold transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3E0049] cursor-pointer disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}
