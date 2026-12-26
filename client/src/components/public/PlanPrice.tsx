import React from 'react';
import { formatCurrencyBrl, formatPriceWithCycle } from '../../lib/api';

interface PlanPriceProps {
  product: { price_cents: number; original_price_cents?: number | null; billing_cycle?: string };
  /** Classes for the price actually charged. */
  className?: string;
}

/** Charged price, preceded by the struck-through original price and discount when on promotion. */
export function PlanPrice({ product, className = '' }: PlanPriceProps) {
  const original = product.original_price_cents ?? 0;
  const onSale = original > product.price_cents;
  const percent = onSale ? Math.floor(((original - product.price_cents) * 100) / original) : 0;
  return (
    <span className="inline-flex shrink-0 flex-col items-end text-right">
      {onSale && (
        <span className="flex items-center gap-1.5 whitespace-nowrap text-xs">
          <span className="text-[#746978]">
            <span className="sr-only">Preço original: </span>
            <s>{formatCurrencyBrl(original)}</s>
          </span>
          {percent > 0 && (
            <span className="rounded-md bg-[#ECF7F1] px-1.5 py-0.5 text-[10px] font-bold text-[#1C6445]">
              {percent}% OFF
            </span>
          )}
        </span>
      )}
      <span className={`whitespace-nowrap ${className}`}>
        {onSale && <span className="sr-only">Preço promocional: </span>}
        {formatPriceWithCycle(product.price_cents, product.billing_cycle)}
      </span>
    </span>
  );
}
