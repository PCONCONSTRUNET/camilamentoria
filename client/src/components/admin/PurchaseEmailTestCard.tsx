import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

/** Sends a sample of the approved-purchase e-mail. Lives inside the settings form, so it never submits. */
export function PurchaseEmailTestCard() {
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);

  async function send() {
    if (sending || !email.trim()) return;
    setSending(true);
    try {
      await apiFetch('/api/admin/settings/test-purchase-email', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      showToast('E-mail de teste enviado. Confira também o spam.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Não foi possível enviar o e-mail.', 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-display text-2xl font-semibold text-[#3E0049]">E-mail de compra aprovada</h2>
        <p className="mt-1 text-sm text-[#665B69]">
          Receba uma cópia de teste do e-mail que a cliente recebe. Nenhuma venda é registrada.
        </p>
      </div>
      <Input
        id="purchase-email-test"
        label="Enviar teste para"
        type="email"
        placeholder="seu@email.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          void send();
        }}
      />
      <Button type="button" variant="outline" loading={sending} disabled={!email.trim()} onClick={() => void send()}>
        <Send className="h-4 w-4" />
        Enviar e-mail de teste
      </Button>
    </Card>
  );
}
