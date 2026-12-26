import React from 'react';

/** Last resort: replaces a blank page with a way to continue. */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[APP]', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#FAF8F5] px-6 text-center">
        <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
          Não conseguimos abrir esta página
        </h1>
        <p className="max-w-sm text-sm text-[#564D58]">
          Atualize para tentar de novo. Se você acabou de pagar, fique tranquila: seu pagamento e seu
          acesso continuam registrados.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-[48px] rounded-xl bg-[#3E0049] px-6 text-sm font-semibold text-white"
        >
          Atualizar página
        </button>
        <a href="/" className="text-xs font-semibold text-[#3E0049] underline">
          Ir para a página inicial
        </a>
      </div>
    );
  }
}
