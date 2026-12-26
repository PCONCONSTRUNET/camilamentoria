import React from 'react';
import { useConfig } from '../../context/ConfigContext';
import { formatCurrencyBrl, formatPriceWithCycle } from '../../lib/api';
import { formatInterestFreeOffer } from '../../lib/cardFees';

interface PlanPriceProps {
  product: { price_cents: number; original_price_cents?: number | null; billing_cycle?: string };
  /** Classes for the price actually charged. */
  className?: string;
}

/** Charged price, with the original price on promotions and the interest-free card offer. */
export function PlanPrice({ product, className = '' }: PlanPriceProps) {
  const { config } = useConfig();
  const interestFree = formatInterestFreeOffer(product.price_cents, config?.cardFees);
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
      {interestFree && (
        <span className="mt-0.5 whitespace-nowrap text-[11px] font-semibold text-[#1C6445] sm:text-xs">
          ou {interestFree}
        </span>
      )}
    </span>
  );
}
