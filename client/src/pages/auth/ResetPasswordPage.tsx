import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { apiFetch, ApiError } from '../../lib/api';

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('As senhas digitadas não coincidem.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível redefinir a senha.');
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
          {done ? (
            <div className="text-center">
              <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-[#1C6445]" />
              <h1 className="font-display text-2xl font-semibold text-[#3E0049]">
                Senha redefinida!
              </h1>
              <p className="mt-2 text-sm text-[#665B69]">
                Você já pode acessar sua conta com a nova senha.
              </p>
              <Link to="/membros/login" className="mt-5 block">
                <Button fullWidth>Ir para o login</Button>
              </Link>
            </div>
          ) : (
            <>
              <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
                Criar Nova Senha
              </h1>
              <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                <Input
                  label="Nova senha (mínimo 8 caracteres)"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  required
                />
                <Input
                  label="Confirmar nova senha"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  minLength={8}
                  required
                />
                {error && <p className="text-sm text-[#9E2A3B]">{error}</p>}
                <Button type="submit" fullWidth loading={loading} disabled={!token}>
                  Salvar nova senha
                </Button>
              </form>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
