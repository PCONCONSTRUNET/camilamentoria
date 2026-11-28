import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../lib/api';

export function AdminLoginPage() {
  const { user, loading, login, logout } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!loading && user?.role === 'admin') {
    return <Navigate to="/studio-elo-7k9m" replace />;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email.trim(), password, 'admin');
      navigate('/studio-elo-7k9m', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível conectar ao servidor. Verifique se o backend está ativo.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col overflow-y-auto bg-[#FAF8F5] px-4 py-8 pt-safe pb-safe">
      <div className="mx-auto my-auto w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo variant="transparent" size="lg" />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#F0DCAD] bg-[#FBF4E3] px-3 py-1 text-xs font-semibold text-[#9A6306]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Ambiente Administrativo Privado
          </span>
        </div>

        <Card padding="lg" className="shadow-[0_10px_30px_rgba(41,0,49,0.06)]">
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Acesso Exclusivo
          </h1>
          <p className="mt-1 text-sm text-[#665B69]">
            Painel de gestão da Mentoria ELO — Camila Machado.
          </p>

          {!loading && user?.role === 'member' && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F0DCAD] bg-[#FBF4E3] px-3.5 py-2.5 text-xs text-[#7A5106]">
              <span>
                Sessão de cliente ativa (<strong>{user.email}</strong>). Entre abaixo como admin
                para alternar.
              </span>
              <button
                type="button"
                onClick={() => void logout()}
                className="font-semibold text-[#3E0049] underline"
              >
                Sair do cliente
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <Input
              label="E-mail administrativo"
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label="Senha"
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            {error && (
              <div className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] px-3.5 py-2.5 text-sm text-[#942435]">
                {error}
              </div>
            )}

            <Button type="submit" fullWidth size="lg" loading={submitting}>
              Entrar no painel administrativo
            </Button>
          </form>

          <div className="mt-5 flex items-center justify-between border-t border-[#EFEAE4] pt-4 text-xs text-[#665B69]">
            <Link to="/recuperar-senha" className="font-medium text-[#3E0049] hover:underline">
              Recuperar senha
            </Link>
            <Link to="/login" className="hover:text-[#3E0049]">
              Área de membros →
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
