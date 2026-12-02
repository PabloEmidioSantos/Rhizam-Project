# Runbook de produção

Este documento descreve a arquitetura e as verificações locais necessárias antes de publicar o Rhizam. A auditoria deste runbook não confirma o estado atual do projeto Supabase, da Vercel, do Turnstile ou do SMTP.

## Arquitetura e fluxos

- O frontend é uma SPA React/Vite. As rotas principais são `/`, `/admin/login`, `/admin/*` e `/cliente`; `/inicio` redireciona para `/`.
- O Supabase Auth mantém a sessão. O frontend consulta `admin_users` e `clients` para exibir a área correta, mas a autorização efetiva dos dados depende de RLS no PostgreSQL.
- Administradores gerenciam clientes, solicitações de contato, projetos e atualizações. Clientes só podem ler o próprio perfil, seus projetos e as atualizações marcadas como visíveis.
- O formulário de contato chama `create-contact-request`, que valida o payload, aplica honeypot e limite de envios e grava a solicitação com credenciais somente de servidor.
- O convite administrativo chama `create-client-invitation`. A função confere o JWT e o vínculo em `admin_users`, envia o convite pelo Supabase Auth e vincula a conta ao registro de cliente.
- O cadastro público cria primeiro uma conta Auth com CAPTCHA e confirmação de e-mail. O rascunho do projeto fica em `localStorage` até a conclusão. Após a confirmação, `complete-client-onboarding` valida o JWT e o e-mail confirmado e chama `complete_client_onboarding`, que associa o cliente e cria a proposta com status `review`.
- A implementação atual usa o UUID do usuário como `projects.id` no onboarding, tornando a conclusão idempotente e limitando esse fluxo a um projeto por usuário. O schema permite vários projetos por cliente; a regra de negócio de um projeto por conta precisa ser confirmada pelo responsável do produto antes de mudar esse comportamento.

O rascunho de onboarding pode conter dados comerciais e fica armazenado no navegador até a conclusão ou limpeza do cadastro. Não use dispositivos compartilhados para esse fluxo.

## Configuração do frontend

Configure estas variáveis no ambiente local e nos ambientes correspondentes da Vercel. Os valores devem ser definidos pelo administrador; este repositório não contém valores de produção:

| Variável | Uso |
|---|---|
| `VITE_SUPABASE_URL` | URL HTTPS do projeto Supabase |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Chave pública publishable/anon; nunca uma chave `service_role` ou `sb_secret_*` |
| `VITE_TURNSTILE_SITE_KEY` | Site key pública do widget Turnstile |
| `VITE_WHATSAPP_NUMBER` | Número comercial confirmado, somente dígitos, com código do país |

Os arquivos `.env.example` e `.env.local.example` listam somente os nomes. Arquivos `.env` locais são ignorados pelo Git. Não use o prefixo `VITE_` para segredos.

## Configuração do Supabase e serviços externos

As três primeiras variáveis abaixo são fornecidas pelo runtime Supabase; confirme que estão disponíveis para as funções. Configure as demais como secrets no ambiente de Edge Functions, nunca no bundle do frontend:

| Nome | Uso |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Identidade do projeto para validar JWT em funções autenticadas |
| `SUPABASE_SERVICE_ROLE_KEY` | Operações privilegiadas no servidor; mantenha restrita às Edge Functions |
| `CORS_ALLOW_ORIGIN` | Origens exatas do site, separadas por vírgula; inclua cada origem usada em produção |
| `CONTACT_RATE_LIMIT_SECRET` | Segredo aleatório usado para criar fingerprints HMAC do limite de contato |
| `CLIENT_INVITE_REDIRECT_URL` | URL absoluta do callback de convite, por exemplo `https://seu-dominio/cliente?setup=1`; sua origem também precisa constar em `CORS_ALLOW_ORIGIN` |

O código não lê uma chave Resend diretamente. Se Resend for o provedor SMTP do Supabase Auth, configure-o em Authentication > SMTP Settings e confirme remetente, domínio e registros de autenticação de e-mail no painel do provedor, sem colocar credenciais no frontend.

Para o Turnstile, configure o hostname do site no Cloudflare, use a Site Key pública no frontend e configure a Secret Key na integração CAPTCHA do Supabase Auth. A CSP da Vercel permite `https://challenges.cloudflare.com` em `script-src` e `frame-src`; o widget não usa Pre-clearance.

Em Authentication > URL Configuration, permita as URLs absolutas que o fluxo usa, com cada domínio ativo: `https://seu-dominio/cliente?complete=1` para confirmação, `https://seu-dominio/cliente?setup=1` para convite e `https://seu-dominio/cliente?recovery=1` para recuperação de senha. Confirme que o SMTP envia os templates para os endereços corretos.

## Banco, migrations e Edge Functions

Não execute migrations nem publique funções antes de reconciliar o estado remoto:

1. Faça a auditoria read-only de [../supabase/audit_schema.sql](../supabase/audit_schema.sql). Execute as consultas separadamente e só consulte `supabase_migrations.schema_migrations` se a verificação de `to_regclass` confirmar que o ledger existe.
2. Compare tabelas, colunas, índices, constraints, funções, proprietários, grants, RLS e todas as políticas com o schema esperado. Confirme em especial a unicidade de `clients.auth_user_id` e do e-mail normalizado, `projects.id` como chave primária, a FK `projects.client_id`, o status `review` e o limite da descrição.
3. Não reaplique `202611190001_initial_schema.sql` em um banco existente. `supabase/manual/202612010001_incremental_schema.sql` é um script manual fora do diretório de migrations do CLI; aplique-o somente se a auditoria provar que as estruturas incrementais estão ausentes. Ele substitui as políticas conhecidas pelo projeto e aborta diante de qualquer política não reconhecida, que deve ser revisada manualmente.
4. Depois de confirmar o schema incremental, aplique `202612020001_secure_client_onboarding.sql` pelo processo aprovado. Ela substitui a definição da função com `CREATE OR REPLACE`, não cria tabelas nem altera colunas/constraints, revoga execução de `PUBLIC`, `anon` e `authenticated` e concede execução a `service_role`. `CREATE OR REPLACE` preserva o proprietário existente; confira o proprietário, assinatura única, `SECURITY DEFINER`, `search_path` vazio e grants no painel após a aplicação.
5. Configure os segredos e URLs antes de publicar as funções. `supabase/config.toml` define `verify_jwt = true` para `create-client-invitation` e `complete-client-onboarding`; `create-contact-request` é pública e valida a origem configurada.
6. Publique primeiro as dependências do banco e, depois, as Edge Functions pelos comandos documentados em `package.json`: `npm run functions:deploy` para contato, `npm run functions:deploy:clients` para convites e `npm run functions:deploy:onboarding` para onboarding. Estes comandos não foram executados nesta auditoria.

Não use `npm run db:push` até reconciliar o ledger remoto com todas as migrations locais. A ausência do ledger ou de uma linha não prova que o schema correspondente esteja ausente.

## Validação pós-publicação

Use uma conta e dados de teste controlados e verifique:

1. Build e carregamento de `/`, `/admin/login`, `/admin/*` e `/cliente`, sem erros no console ou nos recursos da CSP.
2. Login/logout e recuperação de senha, callbacks permitidos e tratamento de sessão expirada.
3. Acesso administrativo somente para uma conta presente em `admin_users`; cliente A não consegue ler dados do cliente B.
4. Envio de contato, resposta da função, validação do honeypot e limite; confira o registro no painel sem expor dados em logs.
5. Turnstile, confirmação de e-mail, conclusão do onboarding, status `review`, retomada do rascunho e ausência de duplicação após repetição controlada.
6. Convite administrativo, definição de senha e associação ao cliente correto.
7. Visualização de projetos e somente das atualizações compartilhadas com o cliente.

O convite combina Auth e PostgreSQL, que não compartilham uma transação. Se o convite for enviado e a gravação do vínculo falhar, a função retorna erro e o caso pode exigir reconciliação administrativa no Supabase antes de nova tentativa.

## Rollback

- Para uma regressão do frontend, use o rollback da implantação anterior na Vercel e confira novamente as rotas e os callbacks.
- Para Edge Functions, publique uma versão previamente revisada e conhecida como funcional; não remova segredos nem funções como tentativa de rollback.
- Para mudanças de banco, prefira uma migration corretiva revisada. Não reverta com `DROP` de tabelas, colunas, políticas ou funções sem backup, análise de dependências e aprovação explícita. O script incremental está envolvido em transação, mas isso não substitui a auditoria nem um plano de recuperação.
- Após qualquer rollback, valide autenticação, RLS e os fluxos de contato e cliente antes de reabrir o tráfego.

## Pendências que exigem confirmação externa

- Confirmar o ledger e o schema efetivamente existentes no Supabase, inclusive políticas desconhecidas e proprietário/grants da função de onboarding.
- Confirmar se o produto pretende limitar o onboarding a uma proposta por usuário Auth.
- Configurar e validar SMTP/Resend, URLs de redirecionamento, Turnstile e segredos das Edge Functions.
- Confirmar as variáveis por ambiente e os domínios permitidos na Vercel e no Cloudflare.

Os comandos locais `npm test`, `npm run lint`, `npm run build` e `npm audit` validam o código e dependências locais; não comprovam que o banco remoto ou as Edge Functions estejam configurados ou publicados.
