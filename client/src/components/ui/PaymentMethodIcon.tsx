import React from 'react';
import { Banknote } from 'lucide-react';

export function PaymentMethodIcon({
  method,
  size = 24,
  className = '',
}: {
  method: string;
  size?: number;
  className?: string;
}) {
  if (method === 'pix') {
    return (
      <img
        src="/icons/pix.png"
        alt="Pix"
        width={size}
        height={size}
        className={`shrink-0 object-contain ${className}`}
      />
    );
  }
  if (method === 'credit_card') {
    return (
      <img
        src="/icons/bank-card.png"
        alt="Cartão de Crédito"
        width={size}
        height={size}
        className={`shrink-0 object-contain ${className}`}
      />
    );
  }
  return <Banknote className={`shrink-0 text-[#3E0049] ${className}`} style={{ width: size, height: size }} />;
}
