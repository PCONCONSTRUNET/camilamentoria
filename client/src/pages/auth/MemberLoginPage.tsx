import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, Sparkles } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { ApiError } from '../../lib/api';

export function MemberLoginPage() {
  const { user, loading, login } = useAuth();
  const { config } = useConfig();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!loading && user?.role === 'member' && user.status === 'active') {
    return <Navigate to="/app" replace />;
  }
  if (!loading && user?.role === 'admin') {
    return <Navigate to="/studio-elo-7k9m" replace />;
  }

  const isPendingPayment = !loading && user?.role === 'member' && user.status === 'pending';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email, password, 'member');
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível entrar.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col justify-between bg-[#FAF8F5] px-4 py-8 pt-safe pb-safe">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
        <div className="mb-7 flex flex-col items-center text-center">
          <BrandLogo variant="transparent" size="xl" />
          <p className="mt-3 max-w-xs text-xs font-medium tracking-wide text-[#665B69]">
            {config?.platformTagline ??
              'Desenvolvimento pessoal e profissional com hipnose integrativa'}
          </p>
        </div>

        <Card padding="lg" className="shadow-[0_10px_30px_rgba(41,0,49,0.06)]">
          <div className="mb-5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F0DCAD] bg-[#FBF4E3] px-3 py-1 text-[11px] font-semibold tracking-wide text-[#9A6306]">
              <Lock className="h-3 w-3" />
              Acesso exclusivo após a compra
            </span>
            <h1 className="mt-3 font-display text-3xl font-semibold text-[#3E0049]">
              Área de Membros
            </h1>
            <p className="mt-1 text-sm text-[#665B69]">
              Disponível somente para clientes com compra confirmada. Entre com o e-mail e senha
              cadastrados no checkout.
            </p>
          </div>

          {isPendingPayment && (
            <div className="mb-4 rounded-xl border border-[#F0DCAD] bg-[#FBF4E3] px-3.5 py-2.5 text-sm text-[#9A6306]">
              Seu cadastro está aguardando confirmação do pagamento. Assim que a compra for
              aprovada, seu acesso à área de membros será liberado automaticamente.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="E-mail"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="seuemail@exemplo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label="Senha"
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder="••••••••"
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
              Entrar na área de membros
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="mt-5 flex flex-col gap-3 border-t border-[#EFEAE4] pt-4 text-center text-sm">
            <Link
              to="/recuperar-senha"
              className="font-medium text-[#3E0049] hover:underline"
            >
              Esqueci minha senha
            </Link>
            <Link
              to="/#programas"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#F0DCAD] bg-[#FBF4E3] px-4 text-sm font-semibold text-[#9A6306] transition hover:bg-[#F7EACA]"
            >
              <Sparkles className="h-4 w-4" />
              Ainda não comprou? Ver programas disponíveis
            </Link>
          </div>
        </Card>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-xs text-[#746978]">
          <Link to="/" className="hover:text-[#3E0049]">
            Página inicial
          </Link>
          <span>•</span>
          <Link to="/termos" className="hover:text-[#3E0049]">
            Termos de Uso
          </Link>
          <span>•</span>
          <Link to="/privacidade" className="hover:text-[#3E0049]">
            Privacidade (LGPD)
          </Link>
          <span>•</span>
          <Link to="/reembolso" className="hover:text-[#3E0049]">
            Reembolso (7 dias)
          </Link>
        </div>
      </div>
    </div>
  );
}
