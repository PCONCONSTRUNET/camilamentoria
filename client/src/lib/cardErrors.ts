/** Explains a Mercado Pago `status_detail` for a declined card in words the customer can act on. */
export function describeCardRefusal(detail?: string): string {
  switch (detail) {
    case 'cc_rejected_insufficient_amount':
      return 'Cartão sem limite suficiente. Tente em mais parcelas ou use outro cartão.';
    case 'cc_rejected_bad_filled_security_code':
      return 'Código de segurança (CVV) incorreto. Confira e tente de novo.';
    case 'cc_rejected_bad_filled_date':
      return 'Validade incorreta. Confira e tente de novo.';
    case 'cc_rejected_bad_filled_card_number':
    case 'cc_rejected_bad_filled_other':
      return 'Algum dado do cartão está incorreto. Confira número, nome, validade, CVV e CPF do titular.';
    case 'cc_rejected_call_for_authorize':
      return 'O banco pediu sua autorização. Libere a compra no app do banco e tente de novo.';
    case 'cc_rejected_card_disabled':
      return 'Cartão bloqueado para compras online. Libere no app do banco ou use outro cartão.';
    case 'cc_rejected_duplicated_payment':
      return 'Já existe um pagamento igual a este. Confira sua fatura antes de tentar de novo.';
    case 'cc_rejected_invalid_installments':
      return 'Este cartão não aceita essa quantidade de parcelas. Escolha outra opção.';
    case 'cc_rejected_max_attempts':
      return 'Limite de tentativas atingido para este cartão. Use outro cartão ou pague com Pix.';
    case 'cc_rejected_high_risk':
    case 'cc_rejected_blacklist':
      return 'O pagamento não passou na análise de segurança. Use outro cartão ou pague com Pix.';
    default:
      return 'O banco não autorizou o pagamento. Tente outro cartão ou pague com Pix.';
  }
}
