# Portal IECVK • Gestão 2027

Portal administrativo full-stack da **Igreja Congregacional de Vila Kennedy (IECVK)** — *Uma família de amor e fé* — construído a partir do layout `Interface_IECVK_V3.pdf`, com contas pessoais, compartilhamento de informações entre membros, controle de autoria (edição/exclusão), banco de dados SQLite nativo e armazenamento privado de PDFs e fotos.

## Requisitos

- **Node.js 22.5+** (testado em Node 24.11) — **zero dependências externas** (`npm install` não é necessário).

## Como executar localmente

```bash
node server.js
```

Acesse no navegador:

```
http://127.0.0.1:3000
```

## Como subir no Cloudflare Pages (recomendado — via GitHub)

O projeto já inclui **Cloudflare Pages Functions** (`functions/api/[[path]].js`), migração SQL (`migrations/0001_init.sql`) e auto-inicialização do banco **Cloudflare D1** (SQLite serverless gratuito).

1. No painel da Cloudflare, vá em **Storage & Databases → D1 SQL Database** e crie um banco (ex.: `iecvk-db`).
2. Em **Workers & Pages → Create → Pages → Connect to Git**, conecte o repositório `CRM-Iecvk/Crm-Iec`:
   - **Production branch:** `main`
   - **Build command:** *(deixe vazio)*
   - **Build output directory:** `public`
3. Nas configurações do projeto criado (**Settings → Bindings → Add → D1 database**):
   - **Variable name:** `DB`
   - **D1 database:** selecione `iecvk-db` (em *Production* e *Preview*)
4. Em **Settings → Variables and Secrets**, defina a conta do **Administrador Geral**:
   - `ADMIN_NAME` (ex.: `Pr. Roberto Mendes`)
   - `ADMIN_EMAIL` (ex.: `admin@iecvk.org.br`)
   - `ADMIN_PASSWORD` *(como Secret)*
5. Faça um novo deploy (ou um push na `main`). Na primeira requisição, todas as tabelas e o Administrador Geral são criados automaticamente no D1.

## Como subir em servidor Node.js tradicional (Render, Railway, VPS, Docker)

1. Configure as variáveis de ambiente (veja `.env.example`):
   - `PORT` (fornecida automaticamente pela plataforma; quando definida, o servidor escuta em `0.0.0.0`)
   - `ADMIN_NAME`, `ADMIN_EMAIL` e `ADMIN_PASSWORD` (usadas na primeira inicialização para criar a conta do **Administrador Geral**)
   - Opcionalmente `IECVK_DATA_DIR` e `IECVK_STORAGE_DIR` apontando para um disco/volume persistente (para manter o banco `iecvk.sqlite` e os PDFs/fotos privados entre deploys)
2. Comando de inicialização:
   ```bash
   node server.js
   ```

## Regras de contas, compartilhamento e permissões

- **Contas pessoais:** qualquer membro pode criar sua própria conta na aba **Criar conta pessoal** da tela inicial (sem contas de teste expostas).
- **Informações compartilhadas:** todas as informações lançadas no portal (Agenda, Pedidos de arte, Planejamento semestral, Escalas, Atas de Reuniões, Diretoria da Igreja e Comunicados) são **visíveis para todos os membros autenticados**.
- **Edição e exclusão restritas ao autor:** quando uma pessoa lança um registro pela conta dela, os outros membros **conseguem visualizar**, mas **não conseguem editar nem excluir** (`403 Forbidden`).
- **Administrador Geral:** único perfil com permissão para **editar e excluir qualquer registro de qualquer conta**, além de gerenciar usuários e perfis em **Configurações → Gestão de Usuários**.

## Segurança

- **Senhas:** armazenadas com `scrypt` + salt aleatório por usuário.
- **Sessões:** cookies `HttpOnly; SameSite=Lax` (com `Secure` automático atrás de proxy HTTPS).
- **Arquivos privados:** PDFs de Atas e fotos da Diretoria ficam fora de `public/` (em `storage/private/`), com validação de assinatura binária (*magic bytes*) e entrega exclusiva via `/api/files/:id` para usuários autenticados.

## Executar testes automatizados

```bash
node --test tests/api.test.js
```
