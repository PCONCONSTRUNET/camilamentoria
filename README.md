# Camila Integrativa Mentoria

Plataforma profissional **mobile-first** de mentorias e área de membros para desenvolvimento pessoal e profissional com hipnose integrativa.

## Sumário

- [Visão Geral](#visão-geral)
- [Requisitos do Ambiente](#requisitos-do-ambiente)
- [Instalação e Execução Local](#instalação-e-execução-local)
- [Credenciais e Variáveis de Ambiente](#credenciais-e-variáveis-de-ambiente)
- [Integração Google Calendar e Google Meet](#integração-google-calendar-e-google-meet)
- [Gateways de Pagamento e Webhooks](#gateways-de-pagamento-e-webhooks)
- [PWA e Notificações Push](#pwa-e-notificações-push)
- [Testes e Validação](#testes-e-validação)
- [Publicação Futura em VPS e LiveKit](#publicação-futura-em-vps-e-livekit)

---

## Visão Geral

A plataforma possui dois ambientes independentes:
- **Painel Administrativo Privado (`/admin`)**: dashboard executivo, gestão de clientes, produtos/programas, módulos e aulas (vídeo, áudio, texto, PDF, material complementar, links e exercícios), mentorias individuais e coletivas com integração Google Calendar/Meet, módulo financeiro modular, avisos, notificações, backups e log de auditoria.
- **Área de Membros (`/app`)**: interface mobile-first com navegação inferior (Início, Conteúdos, Mentorias, Contato, Perfil), player de aulas com retomada automática, acompanhamento de progresso, agenda de mentorias com contagem regressiva, central de notificações e instalação como PWA.
- **Checkout (`/checkout`)**: seleção de programas, cadastro/login de cliente e integração modular com gateways de pagamento e liberação automática via webhook validado.

## Requisitos do Ambiente

- **Node.js `>= 22.5.0`** (recomendado Node 22+ ou 26, utilizando `node:sqlite` nativo)
- **npm `>= 10`**

## Instalação e Execução Local

1. Instale as dependências na raiz do projeto:
   ```bash
   npm install
   ```

2. Configure o arquivo de variáveis de ambiente:
   ```bash
   cp .env.example .env
   ```
   *(No Windows PowerShell: `Copy-Item .env.example .env`)*

3. Popule o banco de dados inicial (apenas em ambiente `development` — cria a administradora inicial e dados de desenvolvimento para validação local):
   ```bash
   npm run db:seed
   ```

4. Inicie o backend e o frontend simultaneamente:
   ```bash
   npm run dev
   ```
   - Frontend (Mobile-First PWA): `http://localhost:5173`
   - API Backend: `http://localhost:3001`
   - Painel Administrativo: `http://localhost:5173/admin/login`
   - Área de Membros: `http://localhost:5173/login`
   - Checkout: `http://localhost:5173/checkout`

## Credenciais e Variáveis de Ambiente

Consulte [`.env.example`](.env.example) para a lista completa. Em produção (`NODE_ENV=production`):
- Altere `SESSION_SECRET` e `ENCRYPTION_SECRET` para segredos aleatórios de pelo menos 32 bytes (`openssl rand -hex 32`).
- Defina `COOKIE_SECURE=true` atrás de HTTPS.
- Defina `ADMIN_EMAIL` e `ADMIN_INITIAL_PASSWORD` fortes. Não há cadastro público de administradores.
- **Importante**: Dados de demonstração nunca são semeados automaticamente em `NODE_ENV=production`.

## Integração Google Calendar e Google Meet

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/), crie ou selecione um projeto e ative a **Google Calendar API**.
2. Configure a **Tela de Consentimento OAuth** e crie credenciais **ID do cliente OAuth 2.0 (Aplicativo da Web)**.
3. Cadastre o URI de redirecionamento autorizado:
   - Local: `http://localhost:3001/api/integrations/google/callback`
   - Produção: `https://SEU_DOMINIO/api/integrations/google/callback`
4. Preencha `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_REDIRECT_URI` no `.env`.
5. No Painel Administrativo → **Configurações → Integração Google**, clique em **Conectar conta Google**.
6. Os tokens OAuth são armazenados criptografados (AES-256-GCM) no servidor. Caso a conta não esteja conectada, o sistema informa claramente o status e permite inserir o link da reunião manualmente sem gerar links fictícios.

## Gateways de Pagamento e Webhooks

A camada financeira implementa adaptadores independentes para:
- **Efí Bank** (`EFI_CLIENT_ID`, `EFI_CLIENT_SECRET`, `EFI_PIX_KEY`, `EFI_WEBHOOK_HMAC_SECRET`)
- **Mercado Pago** (`MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`)
- **Stripe** (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`)

Endpoints de webhook prontos:
- `POST /api/webhooks/efi`
- `POST /api/webhooks/mercadopago`
- `POST /api/webhooks/stripe`

A liberação de acesso ocorre exclusivamente no backend após validação de assinatura e proteção contra reenvio duplicado (`webhook_events`).

## PWA e Notificações Push

- Manifesto em `client/public/manifest.webmanifest` e Service Worker em `client/public/sw.js` com os ícones gerados a partir da logomarca oficial.
- Para Push Web em produção, gere chaves VAPID (`npx web-push generate-vapid-keys`) e configure `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` no `.env`.

## Testes e Validação

- **Testes unitários e de integração da API (autenticação, RBAC, IDOR, conflitos de agenda, Google Meet state machine, idempotência financeira, notificações e backup)**:
  ```bash
  npm test
  ```
- **Build completo (Frontend + Backend)**:
  ```bash
  npm run build
  ```
- **Testes E2E Mobile-First & Fluxos Reais**:
  ```bash
  npm run test:e2e
  ```
- **Backup manual do banco de dados**:
  ```bash
  npm run db:backup
  ```

## Publicação Futura em VPS e LiveKit

- Inclui `Dockerfile` e `docker-compose.yml` prontos para deploy em VPS Linux com proxy reverso HTTPS (Nginx/Caddy/Traefik) e volumes persistentes para `/app/data`, `/app/uploads` e `/app/backups`.
- Para evoluir para videochamadas nativas com **LiveKit Self-Hosted** na Fase 2, basta implementar os métodos pendentes em `server/src/services/conference/LiveKitPlaceholderProvider.ts` e configurar `LIVEKIT_URL`, `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET`.
