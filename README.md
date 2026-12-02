# RHIZAM — Plataforma institucional

Aplicação institucional responsiva em React, Vite e Supabase.

## Tecnologias

- React 19
- React Router
- Vite
- Supabase Auth e PostgreSQL
- Supabase Edge Functions
- ESLint
- Testes nativos com `node:test`

## Material de referência

As orientações fornecidas para imagens e carrossel estão em [docs/Instrução.docx](./docs/Instru%C3%A7%C3%A3o.docx). Esse arquivo é documentação interna e não é publicado como asset do site.

## Desenvolvimento

```powershell
npm install
npm run dev
```

Configure `.env.local` usando [.env.local.example](./.env.local.example).
Defina `VITE_WHATSAPP_NUMBER` como o número comercial confirmado, com código do país e somente dígitos (8 a 15 dígitos). O botão do WhatsApp permanece desativado enquanto o número não estiver configurado.
Para habilitar o cadastro público, defina `VITE_TURNSTILE_SITE_KEY` com a chave pública do widget Cloudflare Turnstile. Configure também a chave secreta correspondente em Authentication > CAPTCHA no Supabase; o formulário não envia cadastro sem o token CAPTCHA.

## Validação

```powershell
npm run build
npm run lint
npm test
npm audit --omit=dev
```

## Supabase

A aplicação exige a configuração de:

- URL do projeto.
- Chave pública publishable ou anon.
- Migration versionada.
- Edge Function `create-contact-request`.
- Edge Function autenticada `create-client-invitation` para convidar clientes pelo painel.
- Edge Function autenticada `complete-client-onboarding` para concluir cadastros após confirmação do e-mail.
- Migration `202612020001_secure_client_onboarding.sql`, que cria apenas uma função PostgreSQL transacional/idempotente, executável somente por `service_role`.
- Secret `CORS_ALLOW_ORIGIN`.
- Secret `CONTACT_RATE_LIMIT_SECRET`.
- Secret `CLIENT_INVITE_REDIRECT_URL`, definido como a URL pública `https://seu-dominio/cliente?setup=1` e incluído na lista de redirecionamentos permitidos em Authentication > URL Configuration; inclua também `https://seu-dominio/cliente?recovery=1` para recuperação de senha.
- Contas administrativas e vínculos de clientes.

Nunca coloque `service_role`, `sb_secret_*` ou segredos privados em variáveis `VITE_*`.

As regras efetivas de autorização são aplicadas por Row Level Security no PostgreSQL.
Configure o envio de e-mails do Supabase Auth (SMTP) e publique a função de convites com `npm run functions:deploy:clients`. Ela exige uma sessão administrativa válida e usa `SUPABASE_SERVICE_ROLE_KEY` somente no servidor.
Habilite confirmação de e-mail em Authentication > Providers > Email e permita o redirecionamento `https://seu-dominio/cliente?complete=1`. Aplique a migration versionada pelo fluxo de banco aprovado e publique o onboarding com `npm run functions:deploy:onboarding`; a função só grava perfil/projeto quando `auth.getUser()` confirma o e-mail. Cadastros públicos também usam as proteções de rate limit e CAPTCHA do Supabase Auth.

Antes de qualquer alteração no banco remoto, execute as consultas de [supabase/audit_schema.sql](./supabase/audit_schema.sql) individualmente no SQL Editor e revise tabelas, colunas, constraints, funções, triggers, grants, políticas e o histórico de migrations. Execute a consulta do ledger somente se a consulta anterior confirmar que a tabela existe. O SQL aditivo em `supabase/manual/202612010001_incremental_schema.sql` é apenas uma proposta para revisão manual: ele substitui somente as políticas conhecidas pelo projeto e aborta se encontrar políticas não reconhecidas. Revise e trate qualquer política desconhecida antes de executar o script; não execute a migration inicial novamente.

Consulte o [runbook de produção](./docs/production-runbook.md) para a arquitetura, variáveis, ordem de validação, configuração externa e procedimento de rollback.
