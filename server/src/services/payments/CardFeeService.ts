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

/**
 * Default Mercado Pago Online Checkout rates (recebimento na hora / D+0):
 * - 1x: 4.98% base processing fee
 * - 2x–6x: 4.98% base + standard online seller-financing schedule (3.38%, 5.07%, 6.76%, 8.45%, 10.14%)
 * - 7x–12x: progressive defaults available if admin increases maxInstallments above 6x
 */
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

export function normalizeCardFeeConfig(raw?: {
  card_fee_passthrough_enabled?: unknown;
  card_max_installments?: unknown;
  card_fee_rates_json?: unknown;
  passThroughEnabled?: unknown;
  maxInstallments?: unknown;
  ratesByInstallment?: unknown;
}): CardFeeConfig {
  const passThroughRaw =
    raw?.passThroughEnabled !== undefined
      ? raw.passThroughEnabled
      : raw?.card_fee_passthrough_enabled;
  const passThroughEnabled =
    passThroughRaw === undefined || passThroughRaw === null
      ? DEFAULT_CARD_FEE_CONFIG.passThroughEnabled
      : passThroughRaw === true || passThroughRaw === 1 || passThroughRaw === '1';

  const maxRaw =
    raw?.maxInstallments !== undefined ? raw.maxInstallments : raw?.card_max_installments;
  const maxParsed = Number(maxRaw);
  const maxInstallments =
    Number.isInteger(maxParsed) && maxParsed >= 1 && maxParsed <= 12
      ? maxParsed
      : DEFAULT_CARD_FEE_CONFIG.maxInstallments;

  let parsedRates: Record<string, unknown> = {};
  if (raw?.ratesByInstallment && typeof raw.ratesByInstallment === 'object') {
    parsedRates = raw.ratesByInstallment as Record<string, unknown>;
  } else if (typeof raw?.card_fee_rates_json === 'string' && raw.card_fee_rates_json.trim()) {
    try {
      const json = JSON.parse(raw.card_fee_rates_json);
      if (json && typeof json === 'object') {
        parsedRates = json as Record<string, unknown>;
      }
    } catch {
      parsedRates = {};
    }
  }

  const ratesByInstallment: Record<string, number> = {};
  for (let i = 1; i <= maxInstallments; i += 1) {
    const key = String(i);
    const val = Number(parsedRates[key]);
    if (Number.isFinite(val) && val >= 0 && val < 50) {
      ratesByInstallment[key] = roundPercent(val);
    } else {
      ratesByInstallment[key] = DEFAULT_CARD_FEE_RATES[key] ?? DEFAULT_CARD_FEE_RATES['6'];
    }
  }

  return {
    passThroughEnabled,
    maxInstallments,
    ratesByInstallment,
  };
}

export function getRateForInstallment(config: CardFeeConfig, installments: number): number {
  const key = String(installments);
  const rate = config.ratesByInstallment[key];
  if (Number.isFinite(rate) && rate >= 0 && rate < 50) {
    return roundPercent(rate);
  }
  return DEFAULT_CARD_FEE_RATES[key] ?? DEFAULT_CARD_FEE_RATES['1'];
}

/**
 * Gross-up calculation so that after the gateway deducts `feeRatePercent` from the total
 * charged to the customer, the merchant nets `baseAmountCents`:
 *   totalAmountCents = round(baseAmountCents / (1 - feeRatePercent / 100))
 */
export function calculateCardInstallmentOption(
  baseAmountCents: number,
  installments: number,
  config: CardFeeConfig = DEFAULT_CARD_FEE_CONFIG,
): CardInstallmentOption {
  const safeBase = Math.max(0, Math.round(baseAmountCents));
  const safeInstallments = Math.max(1, Math.min(config.maxInstallments, Math.round(installments)));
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
  const rows: CardInstallmentOption[] = [];
  for (let n = 1; n <= config.maxInstallments; n += 1) {
    rows.push(calculateCardInstallmentOption(baseAmountCents, n, config));
  }
  return rows;
}
