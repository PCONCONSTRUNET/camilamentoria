export interface CardBrand {
  id: string;
  label: string;
  className: string;
}

const BRANDS: Record<string, CardBrand> = {
  visa: { id: 'visa', label: 'VISA', className: 'bg-[#1A1F71] text-white italic' },
  master: { id: 'master', label: 'Mastercard', className: 'bg-[#252525] text-[#FF9F1C]' },
  elo: { id: 'elo', label: 'Elo', className: 'bg-black text-[#FFCB05]' },
  amex: { id: 'amex', label: 'Amex', className: 'bg-[#016FD0] text-white' },
  hipercard: { id: 'hipercard', label: 'Hipercard', className: 'bg-[#B3131B] text-white' },
  diners: { id: 'diners', label: 'Diners', className: 'bg-[#0079BE] text-white' },
};

/** Brand for a Mercado Pago payment method ID ("visa", "debmaster", ...). */
export function brandFromMethodId(methodId: string): CardBrand | null {
  return BRANDS[methodId.replace(/^deb/, '')] ?? null;
}

const ELO =
  /^(401178|401179|431274|438935|451416|457393|457631|457632|504175|506(699|7\d\d)|509\d{3}|627780|636297|636368|650\d{3}|6516\d\d|6550\d\d)/;

/** Instant guess from the first digits; Mercado Pago confirms it once 8 digits are typed. */
export function guessCardBrand(digits: string): CardBrand | null {
  if (ELO.test(digits)) return BRANDS.elo;
  if (/^(606282|3841)/.test(digits)) return BRANDS.hipercard;
  if (/^3[47]/.test(digits)) return BRANDS.amex;
  if (/^3(0[0-5]|[68])/.test(digits)) return BRANDS.diners;
  if (/^(5[1-5]|2(22[1-9]|2[3-9]|[3-6]|7[01]|720))/.test(digits)) return BRANDS.master;
  if (/^4/.test(digits)) return BRANDS.visa;
  return null;
}
