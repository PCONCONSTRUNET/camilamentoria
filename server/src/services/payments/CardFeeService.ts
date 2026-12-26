export interface CardFeeConfig {
  passThroughEnabled: boolean;
  maxInstallments: number;
  /** Installments 1..N charged at the plain price (merchant absorbs the fee). 0 = none. */
  interestFreeInstallments: number;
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
  interestFreeInstallments: 0,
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
  card_interest_free_installments?: unknown;
  card_fee_rates_json?: unknown;
  passThroughEnabled?: unknown;
  maxInstallments?: unknown;
  interestFreeInstallments?: unknown;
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

  const freeParsed = Number(raw?.interestFreeInstallments ?? raw?.card_interest_free_installments ?? 0);
  const interestFreeInstallments =
    Number.isInteger(freeParsed) && freeParsed > 0 ? Math.min(freeParsed, maxInstallments) : 0;

  const ratesByInstallment: Record<string, number> = {};
  for (let i = 1; i <= maxInstallments; i += 1) {
    const key = String(i);
    ratesByInstallment[key] = DEFAULT_CARD_FEE_RATES[key] ?? DEFAULT_CARD_FEE_RATES['6'];
  }

  return {
    passThroughEnabled,
    maxInstallments,
    interestFreeInstallments,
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
  const gatewayRate = getRateForInstallment(config, safeInstallments);
  const interestFree = safeInstallments <= (config.interestFreeInstallments ?? 0);
  const rawRate = config.passThroughEnabled && !interestFree ? gatewayRate : 0;

  if (rawRate <= 0 || safeBase === 0) {
    return {
      installments: safeInstallments,
      baseAmountCents: safeBase,
      feeRatePercent: 0,
      feeCents: 0,
      totalAmountCents: safeBase,
      installmentAmountCents: Math.round(safeBase / safeInstallments),
      // Fee not passed on: the merchant absorbs it
      estimatedNetCents: Math.round(safeBase * (1 - gatewayRate / 100)),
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

/**
 * Installment cap for the redirect checkout, where the total is fixed before the customer picks the
 * installments: an interest-free total must not be payable in more installments than were waived.
 */
export function maxInstallmentsForTotal(config: CardFeeConfig, installments: number): number {
  return config.passThroughEnabled && installments <= config.interestFreeInstallments
    ? config.interestFreeInstallments
    : config.maxInstallments;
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
