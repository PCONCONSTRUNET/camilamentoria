# Arquitetura Técnica — Camila Integrativa Mentoria

## 1. Visão Geral

A plataforma **Camila Integrativa Mentoria** foi desenhada com separação estrita entre o ambiente administrativo privado (`/admin/*` e `/api/admin/*`), a área de membros individual (`/app/*` e `/api/member/*`) e o fluxo público de checkout (`/checkout/*` e `/api/checkout/*`).

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     Frontend SPA + PWA (Mobile-First)                   │
│  React 18 + TypeScript + Tailwind CSS v4 + Service Worker + Web Push   │
│  ├── /login & /recuperar-senha  (Autenticação de Membros)               │
│  ├── /app/*                     (Área de Membros — 5 abas inferiores)   │
│  ├── /checkout/:slug?           (Checkout de Produtos e Mentorias)      │
│  ├── /admin/login               (Acesso Privado da Administradora)      │
│  └── /admin/*                   (Painel Administrativo Completo)        │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTPS + Cookie HttpOnly (SameSite=Lax)
┌───────────────────────────────▼─────────────────────────────────────────┐
│                    Backend API Modular (Node.js + Express)              │
│  ├── Auth & RBAC Middleware (scrypt + sessões revogáveis no banco)      │
│  ├── Admin APIs (Dashboard, Clientes, Produtos, Conteúdos, Auditoria)   │
│  ├── Member APIs (Início, Módulos, Progresso, Mentorias, Perfil, Push)  │
│  ├── Protected Media Stream (/api/media/:lessonId com HTTP Range)       │
│  ├── Conference Service (ConferenceProvider -> GoogleCalendarMeet)      │
│  │     └── Slot preparado: LiveKitSelfHostedProvider (Fase 2)           │
│  ├── Financial & Gateway Registry (Efí Bank, Mercado Pago, Stripe)      │
│  │     └── Webhooks validados + Idempotência + Liberação Transacional   │
│  ├── Notification & Reminder Dispatcher (In-App + Web Push + Lembretes) │
│  └── SQLite Persistente (node:sqlite WAL) + Backup Atômico              │
└─────────────────────────────────────────────────────────────────────────┘
```

## 2. Decisões Arquiteturais

1. **Prioridade Mobile-First & PWA Nativo**:
   - Todo layout nasce em viewports de smartphone (`360px–430px`), utilizando `viewport-fit=cover`, `env(safe-area-inset-top/bottom)`, alvos táteis mínimos de `44x44px`, bottom sheets para modais e navegação inferior fixa na área de membros.
   - `manifest.webmanifest` e `sw.js` configurados com ícones derivados da logomarca oficial e suporte a Web Push via VAPID.

2. **Banco de Dados (`node:sqlite`) com Integridade Transacional e Backup**:
   - Utilização do módulo nativo `node:sqlite` (`DatabaseSync`) em modo WAL e chaves estrangeiras habilitadas, garantindo zero dependência de compilação nativa em Windows/Linux e operação local imediata sem exigir VPS.
   - API de backup consistente via `backup()` (`node:sqlite`) gerando snapshots em `backups/`.
   - Camada de consultas encapsulada permitindo migração futura para PostgreSQL na VPS mantendo os contratos dos serviços.

3. **Autenticação, Sessões Revogáveis e Isolamento de Dados (LGPD)**:
   - Senhas armazenadas com `crypto.scrypt` + salt aleatório por usuário + comparação via `crypto.timingSafeEqual`.
   - Sessões opacas armazenadas com hash SHA-256 no banco em cookies `HttpOnly; SameSite=Lax`: quando Camila suspende ou cancela o acesso de um cliente, todas as sessões ativas daquele membro são revogadas imediatamente no backend.
   - Sem rota pública de cadastro administrativo: administradoras só existem via bootstrap controlado por variáveis de ambiente.
   - Isolamento estrito contra IDOR: todas as rotas `/api/member/*` e `/api/media/*` derivam o usuário exclusivamente do cookie autenticado (`req.user.id`) e verificam autorização do produto/aula/mentoria no servidor.
   - Arquivos pagos (PDFs, áudios, vídeos enviados) ficam em `uploads/protected/` e só são servidos via `/api/media/lessons/:id` após validação de matrícula e permissão no backend.

4. **Integração Google Calendar & Google Meet (OAuth 2.0)**:
   - Tokens OAuth (`access_token` e `refresh_token`) criptografados em repouso com AES-256-GCM (`ENCRYPTION_SECRET`) no banco — jamais expostos ao frontend.
   - Criação de eventos com `?conferenceDataVersion=1`, `timeZone: 'America/Sao_Paulo'`, `conferenceData.createRequest` (`hangoutsMeet`), tratamento explícito de status `pending`, `success` e `failure`, polling resiliente de links em processamento, detecção de conflito de horário e fallback para inserção manual de link pela Camila.
   - Abstração `ConferenceProvider` desenhada para suportar **LiveKit Self-Hosted** em uma Fase 2 sem refatorar agendamentos nem a área de membros.

5. **Arquitetura Financeira Modular & Idempotência**:
   - Interface única `PaymentGatewayAdapter` implementada para **Efí Bank**, **Mercado Pago**, **Stripe** e **Manual (Admin)**.
   - Verificação rigorosa de assinatura nos webhooks e tabela `webhook_events` com chave única impedindo processamento duplicado ou liberação dupla de créditos/acessos.
   - Nenhum dado completo de cartão de crédito é recebido ou armazenado pela plataforma.

6. **Fuso Horário Consistente**:
   - Todas as datas e horários são interpretados em `America/Sao_Paulo`, persistidos em ISO 8601 UTC no banco e formatados explicitamente no fuso `America/Sao_Paulo`.
