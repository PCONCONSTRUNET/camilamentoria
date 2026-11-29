export interface CardFeeConfig {
  passThroughEnabled: boolean;
  maxInstallments: number;
  ratesByInstallment: Record<string, number>;
}

export interface CardInstallmentOption {
  installments: number;
  baseAmountCents: number;
  feeRatePercent: number;
  feeCents: number;
  totalAmountCents: number;
  installmentAmountCents: number;
  estimatedNetCents: number;
  passThroughApplied: boolean;
}

export const DEFAULT_CARD_FEE_RATES: Record<string, number> = {
  '1': 4.98,
  '2': 8.36,
  '3': 10.05,
  '4': 11.74,
  '5': 13.43,
  '6': 15.12,
  '7': 16.81,
  '8': 18.5,
  '9': 20.19,
  '10': 21.88,
  '11': 23.57,
  '12': 25.26,
};

export const DEFAULT_CARD_FEE_CONFIG: CardFeeConfig = {
  passThroughEnabled: true,
  maxInstallments: 6,
  ratesByInstallment: {
    '1': DEFAULT_CARD_FEE_RATES['1'],
    '2': DEFAULT_CARD_FEE_RATES['2'],
    '3': DEFAULT_CARD_FEE_RATES['3'],
    '4': DEFAULT_CARD_FEE_RATES['4'],
    '5': DEFAULT_CARD_FEE_RATES['5'],
    '6': DEFAULT_CARD_FEE_RATES['6'],
  },
};

function roundPercent(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getRateForInstallment(config: CardFeeConfig, installments: number): number {
  const key = String(installments);
  const rate = config.ratesByInstallment[key];
  if (Number.isFinite(rate) && rate >= 0 && rate < 50) {
    return roundPercent(rate);
  }
  return DEFAULT_CARD_FEE_RATES[key] ?? DEFAULT_CARD_FEE_RATES['1'];
}

export function calculateCardInstallmentOption(
  baseAmountCents: number,
  installments: number,
  config: CardFeeConfig = DEFAULT_CARD_FEE_CONFIG,
): CardInstallmentOption {
  const safeBase = Math.max(0, Math.round(baseAmountCents));
  const safeMax = Math.max(1, Math.min(12, Math.round(config.maxInstallments || 6)));
  const safeInstallments = Math.max(1, Math.min(safeMax, Math.round(installments || 1)));
  const rawRate = config.passThroughEnabled ? getRateForInstallment(config, safeInstallments) : 0;

  if (!config.passThroughEnabled || rawRate <= 0 || safeBase === 0) {
    return {
      installments: safeInstallments,
      baseAmountCents: safeBase,
      feeRatePercent: 0,
      feeCents: 0,
      totalAmountCents: safeBase,
      installmentAmountCents: Math.round(safeBase / safeInstallments),
      estimatedNetCents: safeBase,
      passThroughApplied: false,
    };
  }

  const totalAmountCents = Math.round(safeBase / (1 - rawRate / 100));
  const feeCents = Math.max(0, totalAmountCents - safeBase);
  const installmentAmountCents = Math.round(totalAmountCents / safeInstallments);
  const estimatedNetCents = Math.round(totalAmountCents * (1 - rawRate / 100));

  return {
    installments: safeInstallments,
    baseAmountCents: safeBase,
    feeRatePercent: rawRate,
    feeCents,
    totalAmountCents,
    installmentAmountCents,
    estimatedNetCents,
    passThroughApplied: feeCents > 0,
  };
}

export function calculateCardInstallmentTable(
  baseAmountCents: number,
  config: CardFeeConfig = DEFAULT_CARD_FEE_CONFIG,
): CardInstallmentOption[] {
  const safeMax = Math.max(1, Math.min(12, Math.round(config.maxInstallments || 6)));
  const rows: CardInstallmentOption[] = [];
  for (let n = 1; n <= safeMax; n += 1) {
    rows.push(calculateCardInstallmentOption(baseAmountCents, n, config));
  }
  return rows;
}

export function formatPercentBr(ratePercent: number): string {
  return `${ratePercent.toFixed(2).replace('.', ',')}%`;
}
