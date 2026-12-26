import React from 'react';
import { CreditCard } from 'lucide-react';
import { useConfig } from '../../context/ConfigContext';
import { getInterestFreeMax } from '../../lib/cardFees';

/** Announces the interest-free limit set by the admin; hidden when none is offered. */
export function InterestFreeBanner() {
  const { config } = useConfig();
  const max = getInterestFreeMax(config?.cardFees);
  if (max < 2) return null;
  return (
    <p className="mx-auto mt-4 flex w-fit items-center gap-2 rounded-full border border-[#CBE7D8] bg-[#ECF7F1] px-4 py-2 text-sm font-semibold text-[#1C6445]">
      <CreditCard className="h-4 w-4 shrink-0" />
      Parcele em até {max}x sem juros no cartão
    </p>
  );
}
