import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MailCheck } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { apiFetch, ApiError } from '../../lib/api';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao solicitar recuperação.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-[#FAF8F5] px-4 py-8">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <BrandLogo variant="transparent" size="lg" />
        </div>
        <Card padding="lg">
          {sent ? (
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ECF7F1] text-[#1C6445]">
                <MailCheck className="h-6 w-6" />
              </div>
              <h1 className="font-display text-2xl font-semibold text-[#3E0049]">
                Verifique seu e-mail
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#665B69]">
                Se o endereço informado estiver cadastrado, enviamos um link válido por 1 hora para
                redefinir sua senha com segurança.
              </p>
              <Link to="/membros/login" className="mt-5 inline-block w-full">
                <Button fullWidth variant="secondary">
                  Voltar ao login
                </Button>
              </Link>
            </div>
          ) : (
            <>
              <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
                Recuperar Senha
              </h1>
              <p className="mt-1 text-sm text-[#665B69]">
                Informe o e-mail da sua conta para receber as instruções.
              </p>
              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <Input
                  label="E-mail cadastrado"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                {error && (
                  <p className="text-sm text-[#9E2A3B]">{error}</p>
                )}
                <Button type="submit" fullWidth loading={loading}>
                  Enviar instruções
                </Button>
              </form>
              <Link
                to="/membros/login"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#3E0049] hover:underline"
              >
                <ArrowLeft className="h-4 w-4" />
                Voltar para entrar
              </Link>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
