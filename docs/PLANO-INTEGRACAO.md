# Plano de Integração — Sistema Interno SciTec jr. + Minerador de Leads

Documento de continuidade: registra o que foi analisado e decidido para que qualquer sessão
de desenvolvimento retome o trabalho sem perder contexto. Itens marcados **[a confirmar]**
têm um padrão já definido, que pode ser ajustado pelo usuário.

---

## 1. Objetivo

Unir ao Sistema Interno (este repositório) a funcionalidade do
[Projeto-Lead-Manager](https://github.com/brinelso/Projeto-Lead-Manager) — minerador de leads
B2B com auditoria de site, classificação e Lead Score — e transformar o sistema em um **site
acessível apenas com e-mail `@scitecjr.com` (Google Workspace)**, com hierarquia real e
permissões verificadas no servidor.

Usuário de referência para testes/bootstrap: **joao.vaz@scitecjr.com** (entra como Presidente).

---

## 2. Estado atual do sistema (diagnóstico)

- Next.js 14 (App Router) + TypeScript + Tailwind + Prisma (**SQLite**). Tudo `'use client'`,
  dados buscados via `fetch('/api/...')`.
- 4 departamentos: NEGOCIOS, ADMJURFIN, GENTE, MIDIAS. Página por departamento em
  `app/setores/[dept]/page.tsx` com abas KANBAN / LEADS (só Negócios) / TOOLS / REQUESTS.
- Fluxo de leads existente: importação de planilha → `RAW` → Triagem Rápida
  (`/tools/lead-filter`) → `PENDING` → Planilha de Leads (`/tools/lead-sheet`) → conversão em
  card na fase **"Reunião marcada"** do "Funil de Vendas & Negociação"
  (`/api/tools/leads/[id]/convert`).

### Problemas encontrados

| Problema | Onde |
|---|---|
| **Sem autenticação real**: login = escolher perfil; id salvo no `localStorage` | `contexts/ProfileContext.tsx`, `app/login/page.tsx` |
| **Nenhuma API verifica usuário/permissão** (qualquer um lê/edita/apaga tudo) | `app/api/**` (não há `middleware.ts`) |
| Permissões só na interface | `setores/[dept]`, `lead-sheet`, `lead-filter` |
| Código `ADMJUR` em vez de `ADMJURFIN` (atalho cai em Negócios) | `app/page.tsx:350`, `app/tools/page.tsx:56-59` |
| Status `RAW` usado mas ausente do tipo `LeadProspectStatus` | `types/index.ts` |
| Páginas de lead não buscam dados se o perfil carregar depois (F5) | `lead-filter` (`useCallback([])`), `lead-sheet` (deps do effect) |
| `contains` sem `mode: 'insensitive'` (vira case-sensitive no Postgres) | `api/tools/leads/route.ts`, `api/tasks/route.ts` |
| Seeds usam `@scitecjr.com.br`; domínio correto é **`@scitecjr.com`** | `prisma/seed*.ts` |
| `tsconfig` inclui `prisma/seed*.ts` e `tests/*.ts` no type-check do build | `tsconfig.json` |

---

## 3. Decisões técnicas

| Tema | Decisão |
|---|---|
| Minerador | **Reescrever em TypeScript dentro do Next.js** (mesmo banco, mesmo deploy) |
| Banco | **Postgres no Neon** (free: 0,5 GB, scale-to-zero, sem cartão) |
| Login | **Auth.js + Google**, `hd=scitecjr.com` + verificação no servidor de `email_verified` e sufixo do e-mail; sessão JWT |
| Proteção | `middleware.ts` em todas as rotas e APIs + helpers de permissão no servidor em cada rota |
| Hospedagem | **Google Cloud Run** (container Next.js `output: 'standalone'`), mesmo projeto GCP do OAuth, Places e Gemini. Consent screen **Internal** (projeto dentro da organização scitecjr.com). Alertas de orçamento + quotas diárias |
| Dev local | Login de desenvolvimento habilitado **somente** com `NODE_ENV=development` e `DEV_LOGIN=true` |
| Mineração longa | Execução em etapas persistidas no banco (`Mineracao` com status/progresso), retomável se a aba fechar |

Variáveis de ambiente previstas: `DATABASE_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID`,
`AUTH_GOOGLE_SECRET`, `ALLOWED_EMAIL_DOMAIN=scitecjr.com`,
`ADMIN_EMAILS=joao.vaz@scitecjr.com`, `DEV_LOGIN`, `GOOGLE_PLACES_API_KEY`,
`PLACES_MONTHLY_LIMIT`, `GEMINI_API_KEY`, `PAGESPEED_API_KEY`.

---

## 4. Hierarquia e permissões

### Estrutura

- **Departamentos** (cada pessoa pertence a **exatamente um**): Negócios, AdmJurFin, Gente, Mídias.
- **Setores** (cada pessoa pode participar de **vários**): Tecnologia e Software, Engenharia e
  Inovação, Design e Concepção, Ciência e Consultoria, Dados e Inteligência.
- **5 tipos de pessoa**: Presidente, Vice-presidente, Gerente de Departamento, Gerente de
  Setor, Assessor.
  - Presidente e Vice são cargos globais.
  - "Gerente de Departamento" = gerente do seu único departamento.
  - "Gerente de Setor" = gerente de um ou mais setores dos quais participa.
  - Assessor = demais membros.
  - O "tipo" exibido é o mais alto que a pessoa tem.

Regras confirmadas:

- Uma pessoa **pode acumular** Gerente de Departamento + Gerente de Setor.
- Presidente e Vice **não têm departamento** e acessam **tudo**. Podem entrar em qualquer projeto, funil, setor ou tarefa como participantes, sem restrição.
- **Apenas um gerente por departamento e um por setor.** Nomear um novo gerente rebaixa o anterior a Assessor/Membro, com confirmação e registro em `AuditLog`. Garantir no banco com índice único parcial. Cobertura de vacância, delegação e nomeação pela liderança responsável: ver o bloco "Gerência oficial, cobertura e delegação (Etapa 9)" abaixo.
- O Gerente de Setor vê o progresso dos membros **somente nas atividades ligadas ao setor** (cards/tarefas/projetos com `unitId` do setor), mesmo que o membro seja de outro departamento.

### Gerência oficial, cobertura e delegação (Etapa 9)

Registro das decisões da spec `.kiro/specs/execucao-projetos/` (D-17 a D-19, D-25, D-27, D-31, D-37 a D-40, D-47 a D-50). Elas **refinam** as regras acima; onde houver diferença, vale este bloco. Os nomes de papéis e a estrutura abaixo são a **configuração inicial da SciTec jr.** (dados, não regra fixa no código).

- **Gerência oficial única por unidade.** Cada unidade (departamento ou setor) tem no máximo um gerente oficial, guardado em `UnitManagerAssignment` (`unitId` único). As colunas `User.departmentRole` e `SectorMember.role`, com seus índices únicos parciais, continuam como estão e são mantidas em sincronia por um único escritor, `lib/org/manager-service.ts`. Não existe gerência oficial múltipla nem gerente adicional.
- **Uma pessoa, um departamento e vários setores.** Cada pessoa pertence a **um** departamento (`User.departmentId`) e pode participar de **vários** setores (`SectorMember`). "Várias unidades" significa o próprio departamento mais os setores de que é membro ativo. Gerenciar dois ou mais departamentos está **fora do escopo** (D-48; o modelo não mudou). O gerente nomeado precisa ser membro ativo da unidade; senão, 422 `MANAGER_NOT_MEMBER`.
- **Estrutura organizacional como dados.** Papéis de direção (`OrgRole`, `OrgRoleHolder`), a quem cada papel responde e a qual papel cada unidade responde (`Unit.reportsToRoleId`). Configuração inicial (D-16): Presidência no topo; abaixo, Vice-Presidência, Diretoria de Projetos e Diretoria Comercial. Vice responde por AdmJurFin e Gente; Diretoria de Projetos por Design e Concepção, Tecnologia e Software, Dados e Inteligência, Ciência e Consultoria e Engenharia e Inovação; Diretoria Comercial por Negócios e Mídias. Sem tela de administração do organograma e sem multi-organização.
- **Nomeação pela liderança responsável.** Nomear ou remover o gerente oficial de uma unidade cabe à Presidência, à Vice e ao titular do papel a que a unidade responde (`canManageManagers(actor, unitCode)`). Titular de outra diretoria não nomeia. A troca continua pedindo confirmação (409 `confirmReplace`), rebaixa o anterior e grava `AuditLog`.
- **Cobertura de vacância.** Unidade sem gerente ativo (sem gerente oficial ou com o gerente inativo) é coberta pelo `Responsavel_Imediato`: os titulares ativos do papel a que a unidade responde ou, se não houver, do primeiro papel acima na cadeia com titular ativo. Quem cobre tem **todas** as permissões de gerente da unidade (inclusive aprovar usuários, fora de projetos) e recebe as notificações correspondentes. Sem ninguém na cadeia, a ação é bloqueada (409 `NO_MANAGER_AVAILABLE`).
- **Delegação temporária: uma ativa por unidade.** O `Responsavel_Imediato` pode delegar as ações de gerente a um assessor ativo **da própria unidade em vacância**. A delegação acrescenta permissões (o responsável continua podendo agir), só vale durante a vacância, é auditada e revogável por quem a concedeu, pela Presidência ou pela Vice. Segunda delegação ativa na mesma unidade: 409 `DELEGATION_ALREADY_ACTIVE`. Se o delegado for nomeado gerente, a delegação é encerrada na mesma transação (`fromDelegation` na auditoria). A interface mostra "Gerente em exercício por cobertura hierárquica" ou "por delegação", sempre ao lado do cargo oficial (`lib/org/labels.ts`).
- **Papel da Diretoria de Projetos.** Papel configurável, concedido e revogado pela Presidência ou pela Vice (`POST /api/org/roles/[code]/grant|revoke`), nunca inferido pelo nome de um cargo. É o responsável geral de todo projeto e a **única** autoridade que conclui, cancela a execução, confirma ou altera o plano e decide sugestões de prazo. Presidência e Vice leem o detalhe de todo projeto, **somente leitura**, sem permissão nova de escrita. Todo membro ativo vê o resumo (nome, descrição, valor previsto, PDF da proposta, status).
- **Permissões comerciais da Etapa 10.** Em `lib/permissions.ts`, `canCloseCard`, `canAdjustCardValue`, `canReopenOrCancelCard`, `canAttachCardDocument`, `canManageCardMeetings`, `canConfirmProjectPlan`, `canViewProjectPlan` e `canViewCardCommercialDetail` autorizam cada ação no servidor pelo papel e pela unidade. O indicador de negócio ganho é uma métrica comercial, **não faturamento**; o valor de projetos concluídos é outro indicador, calculado na execução e sem conversão automática de venda em receita recebida (D-41 a D-61 da Spec comercial e requisitos da Spec de execução).
- **Autorização no servidor, por ação.** A interface e o resumo `org` de `/api/me` apenas orientam a navegação; **nunca são autoridade**. Cada ação protegida recalcula a permissão com dados atuais, lidos só para as unidades que ela toca (`loadActorOrgForUnits`, `loadUnitAuthorities`; helper `withUnitOrg` nas rotas fora de projetos, D-50). **Falha fechada:** se a hierarquia não carregar, a ação responde 503 `ORG_UNAVAILABLE` para todos, inclusive Presidência e Vice, sem recorrer às permissões antigas. **Sem cache de autorização:** uma delegação revogada deixa de valer na verificação seguinte.
- **Cobertura e delegação valem fora dos projetos (D-50)**: funil, card, campos, tarefas, solicitações, leads, auditoria, usuários e painéis. Ver 8.10 para o estado real da implementação.

### Matriz de permissões

| Ação | Presidente | Vice | Gerente Depto | Gerente Setor | Assessor |
|---|---|---|---|---|---|
| Nomear/remover Vice | ✅ | ❌ | ❌ | ❌ | ❌ |
| Nomear/remover Gerentes (depto e setor) | ✅ | ✅ | ❌ | ❌ | ❌ |
| Aprovar novo usuário e colocá-lo no departamento | ✅ | ✅ | ✅ (o seu) | ❌ | ❌ |
| Adicionar/remover membros de um setor | ✅ | ✅ | ❌ | ✅ (os seus) | ❌ |
| Desativar conta | ✅ | ✅ | ✅ (do seu depto) | ❌ | ❌ |
| Ver painel do departamento | todos | todos | o seu | o seu | o seu |
| Ver painel do setor | todos | todos | ❌* | os seus | os seus |
| Ver progresso individual de membros | todos | todos | do seu depto | dos seus setores (só atividades do setor) | só o próprio |
| Entrar/participar de qualquer projeto, funil ou setor | ✅ | ✅ | ❌ | ❌ | ❌ |
| Minerador de leads | ✅ | ✅ | se Negócios | se Negócios | se Negócios |
| Atribuir leads a outras pessoas | ✅ | ✅ | se Negócios | ❌ | assumir lead sem dono |

\* exceto setores dos quais participa.

Desde a Etapa 9, "Nomear/remover Gerentes" também vale para o titular do papel a que a unidade responde (só para as suas unidades), e quem cobre ou recebe delegação numa unidade em vacância tem as permissões de gerente dela. A matriz acima descreve o gerente oficial.

A matriz deve viver em **um único arquivo** (`lib/permissions.ts`) usado pelo servidor e pela interface.

### Fluxo de acesso

1. Primeiro login Google com `@scitecjr.com` → usuário criado com status **PENDENTE** (não vê nada além da tela "Aguardando aprovação").
2. E-mails em `ADMIN_EMAILS` entram direto como **Presidente/ATIVO** (bootstrap).
3. Gerente de Departamento (ou Presidência) aprova o pendente colocando-o no seu departamento → **ATIVO**.
4. Gerentes de Setor adicionam membros ativos aos seus setores.
5. Toda mudança de cargo/vínculo gera registro em `AuditLog` (quem, o quê, quando, antes/depois).
6. Contas saem via **desativação** (não exclusão); o gerente redistribui leads/tarefas/cards.

---

## 5. Modelo de dados (Postgres)

```prisma
// Hierarquia
User           { ..., globalRole (PRESIDENTE | VICE_PRESIDENTE | null), status (PENDENTE | ATIVO | INATIVO),
                 departmentId?, departmentRole (GERENTE | ASSESSOR)? }   // remove role/primaryDept
Unit           { id, code, name, type (DEPARTAMENTO | SETOR) }
SectorMember   { userId, unitId(SETOR), role (GERENTE | MEMBRO), @@unique([userId, unitId]) }
AuditLog       { id, actorId, action, targetUserId?, unitId?, before Json?, after Json?, createdAt }

// Funis e tarefas passam a pertencer a uma unidade (departamento OU setor)
Pipe.department -> Pipe.unitId ; Task.department -> Task.unitId

// Minerador (cumulativo)
Company        { id, googlePlaceId? @unique, osmId? @unique, cnpj? @unique, nome, nicho, endereco, bairro,
                 cidade, uf, telefone, website, latitude, longitude, marcaRede, fonte,
                 // snapshot atual desnormalizado para ranking/filtros:
                 categoria, scoreFinal, prioridade, hasSite, isHttps, lastAnalyzedAt }
CompanyAnalysis{ id, companyId, statusCode, isHttps, sslValid, responseTime, categoria, motivos,
                 scoreObjetivo, scoreIa, scoreFinal, prioridade, oportunidadeIa, justificativaIa,
                 pagespeed Json?, tecnologias Json?, createdAt }
MiningRun      { id, bairro, cidade, uf, nichos Json, excluirRedes, iaEnabled, fonte (GOOGLE | OSM | MISTA),
                 status (PENDENTE | EM_ANDAMENTO | CONCLUIDA | ERRO), total, processados, createdById, createdAt }
MiningRunCompany { runId, companyId, isNew }
ApiUsage       { provider, month, count }   // cota Places/Gemini -> fallback automático
ProspectLead   { ..., companyId? }          // liga o fluxo de triagem existente à empresa minerada
```

Regras de dados:

- **Places ToS**: só `place_id` pode ser guardado indefinidamente; latitude/longitude no máximo 30 dias. Para empresas vindas do Google, guardar `place_id` + dados próprios (auditoria, score, CNPJ, anotações) e reatualizar nome/endereço/coordenadas ao abrir a ficha ou remineirar. Dados do OSM podem ser guardados (exigem atribuição ODbL na interface).
- Deduplicação por `googlePlaceId` / `osmId` / `cnpj` e, como fallback, nome normalizado + coordenadas próximas.

---

## 6. Minerador (porte do Lead Manager para TypeScript) — `lib/leads/`

| Módulo Python | Destino TS | Observação |
|---|---|---|
| `config/settings.py` | `lib/leads/config.ts` | nichos (22, em 3 tiers), presets (icp/produto/servico/todos), thresholds (timeout 10s, lento > 2,5s, erro ≥ 400), categorias |
| `overpass_client.py` | `lib/leads/sources/osm.ts` | Nominatim (1 req/s, User-Agent identificável) + Overpass por nicho |
| — | `lib/leads/sources/google-places.ts` | Places API (New) Text/Nearby Search; contador em `ApiUsage`; **esgotou → OSM** |
| `site_analyzer.py` | `lib/leads/site-analyzer.ts` | disponibilidade, status HTTP, HTTPS/SSL, latência |
| `lead_classifier.py` | `lib/leads/classifier.ts` | sem site → "Criar Site do Zero"; erro/sem HTTPS/lento/offline → "Otimização / Segurança"; senão → "Análise de Dados / BI" |
| `lead_scorer.py` | `lib/leads/scorer.ts` | pesos 40 (presença digital) / 25 (ICP) / 35 (IA); prioridade Alta ≥ 70, Média ≥ 40; sem IA → reescala objetivo para 0–100 |
| `ai_analyzer.py` + `prompts.py` | `lib/leads/ai.ts` | Gemini; falha/cota → segue sem IA |
| `pipeline.py` | `lib/leads/pipeline.ts` | processa em lotes persistidos em `MiningRun` |

---

## 7. Telas (estilo visual existente: `bg-slate-950`, roxo/índigo, cards `rounded-2xl`, lucide-react, sonner)

Em Negócios → Ferramentas, o card **"Minerador de Leads"** substitui o placeholder "Enriquecedor B2B".

1. `/tools/lead-miner` — **Minerar**: bairro, cidade, UF, preset/nichos, excluir redes, IA; aviso "bairro já minerado em DD/MM por Fulano (N leads) — ver ou remineirar"; progresso.
2. `/tools/lead-miner/runs` — **Minerações**: histórico pesquisável (bairro, cidade, data, autor, fonte).
3. `/tools/lead-miner/leads` — **Ranking**: base inteira ordenada por score; filtros: cidade, bairro, UF, nicho, categoria, prioridade, faixa de score, tem site/HTTPS, fonte, responsável, status, data da análise; busca; ações em lote (enviar p/ triagem, atribuir, exportar CSV).
4. **Mapa** (Leaflet + tiles OSM) dos leads filtrados, cor por prioridade.
5. **Ficha da empresa**: diagnóstico, detalhamento do score, IA, mensagem de abordagem sugerida, histórico de análises, "assumir lead".
6. Gestão de pessoas (`/team`): pendentes de aprovação, departamento/setores/cargos conforme matriz, auditoria.
7. Painéis: departamento, setor e membro (tarefas abertas/atrasadas/concluídas, cards por fase, solicitações, e em Negócios leads por status/conversão).

---

## 8. Etapas

| Etapa | Conteúdo | Status |
|---|---|---|
| 0 — Fundação | Postgres; Auth.js Google + login dev; middleware; hierarquia (seção 4/5) com permissões no servidor em **todas** as APIs; gestão de pessoas; correção dos problemas da seção 2 | concluída na branch `etapa-0-fundacao` (PR pendente; login Google real depende das credenciais OAuth — ver 8.1) |
| 1 — Minerador | Porte TS, persistência cumulativa, telas Minerar/Minerações/Ranking/Ficha/Mapa, integração com triagem existente | concluída em 2026-09-29 na branch `etapa-1-minerador` (PR pendente; ver 8.2) |
| 2 — Painéis | Departamento, setor e membro | concluída em 2026-10-01 na branch `etapa-2-paineis` (PR pendente; ver 8.3) |
| 3 — Melhorias | Google Places + fallback OSM; PageSpeed Insights; enriquecimento CNPJ (BrasilAPI); detecção Instagram/WhatsApp/tecnologias; mensagem de abordagem por IA | concluída em 2026-10-04 na branch `etapa-3-melhorias` (PR pendente; ver 8.4); ajustes pós-etapa 3 (parar mineração, localização em cascata, abas com/sem contato, resultados progressivos, avaliação dos sem contato) na mesma branch (ver 8.4.1) |
| 4 — Deploy | Dockerfile standalone, Cloud Run, Neon, OAuth Internal, orçamento/quotas, guia passo a passo | arquivos e guias prontos na branch `etapa-4-deploy` (PR pendente; **nada foi implantado**; depende de pessoas; ver 8.5) |

| 5 — Revisão de acesso | Revisão de acesso, dados e painéis; correção do laço de recarga ao deslogar | concluída na branch `etapa-5-revisao-acesso` (PR pendente; ver 8.6 e `docs/AUDITORIA-ACESSO.md`) |
| 6 — Revisão de design | Unificação visual: tokens, `components/ui`, cabeçalho, kanban, modal do card, modais, emojis e cores | concluída na branch `etapa-6-design` (PR pendente; ver 8.7 e `docs/DESIGN.md`) |
| 7 — Funil: Diagnóstico, PDF e janela do card | Regra de progresso no Diagnóstico (servidor), PDF da proposta lido por IA (sugestões revisáveis), janela do card em duas colunas, etapas empilhadas na vertical, "Abrir no Funil" | concluída na branch `etapa-7-funil-melhorias` (PR pendente; ver 8.8; a migração `20261111000000_card_attachments` precisa ser aplicada) |
| 8 — Reestruturação visual | Tema claro/escuro/sistema, tokens semânticos, interface sóbria com o roxo da marca refinado, guarda de design ampliada | concluída na branch `etapa-7-funil-melhorias` (PR pendente; ver 8.9 e `docs/DESIGN.md`) |
| 9 — Execução de projetos | Projeto pós-venda ligado ao Card ganho, etapas por unidade, prazos e pendências do cliente, notificações, estrutura organizacional em dados (gerência oficial única, cobertura de vacância, delegação), painel de execução | **em andamento** na branch `etapa-9-execucao-projetos` (PR pendente; spec `.kiro/specs/execucao-projetos/`; dependência da Spec do fluxo comercial resolvida no código; ver 8.10 e `docs/HANDOFF.md`) |
| 10 — Fluxo comercial e painel de Negócios | Tipos explícitos de etapa, anexos versionados, reuniões RD/RP, fechamento e reversão comercial, plano de projeto, valores/histórico e painel comercial | implementação local na branch existente `etapa-10-fluxo-comercial`; offline: 370 arquivos / 4.087 testes e build passaram; integração comercial executada em `scitec_test` local (78 testes comerciais aprovados); verificação manual no navegador pendente; ver 8.11 e `docs/HANDOFF.md` |
Cada etapa: branch própria a partir desta, PR para `main`, `npm run build` passando antes de entregar.

### 8.1 Registro da Etapa 0

Implementado:

- Postgres com migração versionada (`prisma/migrations/20260929000000_init`): enums, `Unit` (4 departamentos + 5 setores inseridos pela migração), `SectorMember`, `AuditLog`, `Pipe.unitId`, `Task.unitId`; índices únicos parciais (um gerente por departamento/setor) e CHECKs (Presidente/Vice sem departamento).
- Auth.js v5: `auth.config.ts` (edge, usado pelo `middleware.ts`) + `auth.ts` (verificação de `email_verified`, claim `hd` e sufixo do e-mail; bootstrap de `ADMIN_EMAILS`; novos usuários PENDENTE). Login dev (provider `dev-login`) só existe com `NODE_ENV=development` e `DEV_LOGIN=true`.
- `lib/permissions.ts` (matriz única, isomórfica), `lib/api.ts` (`withAuth`: sessão + status lido do banco a cada requisição) aplicados em todas as rotas. Autor de atividades/solicitações sempre vem da sessão.
- Novas APIs: `/api/me`, `/api/units`, `/api/units/[code]/members[/userId]`, `/api/units/[code]/manager` (409 + `confirmReplace` para substituir), `/api/users/[id]/hierarchy` (APPROVE, SET_DEPARTMENT, SET_VICE, REMOVE_VICE, DEACTIVATE, REACTIVATE), `/api/audit`.
- Tela `/team` com abas Membros, Pendentes, Inativos, Departamentos e setores, Auditoria; tela "Aguardando aprovação"; login novo.
- Correções da seção 2 aplicadas (ADMJURFIN, `RAW`, recarga das páginas de lead, `mode: 'insensitive'`, seeds `@scitecjr.com`, tsconfig).

Decisões tomadas na implementação (ajustáveis em `lib/permissions.ts`):

- Funis, tarefas e ferramentas de um departamento/setor ficam **visíveis apenas para seus membros e a Presidência** (antes havia modo "somente leitura" para outros departamentos). Para voltar a permitir leitura, altere `canViewUnit`.
- Solicitações intersetoriais: visíveis para quem solicitou, o responsável e os departamentos de origem/destino; o departamento de destino atende.
- Desativar conta libera cargos (gerência vira Assessor/Membro; Vice perde o cargo). A resposta informa quantos cards/tarefas/leads precisam ser redistribuídos.
- Quem troca de departamento entra como Assessor. Excluir leads: só gerência de Negócios e Presidência.
- Não há mais cadastro manual de membros: o usuário nasce no primeiro login Google.

Para testar o login Google real antes da Etapa 4 (sem depender do Presidente): criar um OAuth Client (Aplicativo da Web) em qualquer projeto GCP, consent screen **External** em modo de teste com as contas `@scitecjr.com` como test users, redirect `http://localhost:3000/api/auth/callback/google`, e preencher `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`. A restrição de domínio continua valendo porque é verificada no servidor.


### 8.2 Registro da Etapa 1

Spec completa em `.kiro/specs/lead-miner/` (requisitos, design e tarefas). Pontos operacionais:

- **Limitação conhecida — limitador do Nominatim por processo.** A fila de 1 req/s (`lib/leads/sources/rate-limit.ts`) vive na memória do processo. Com mais de uma instância o limite global da política do Nominatim pode ser excedido. Na Etapa 4: Cloud Run com `max-instances=1` ou mover o limitador para o banco (tabela de lease).
- **IA opcional.** A chave do Gemini é lida de `GEMINI_API_KEY` (`lib/leads/deps.ts`; opcionais `GEMINI_MODEL` e `GEMINI_MONTHLY_LIMIT`). Sem chave, as minerações rodam normalmente sem análise por IA e ficam com `iaDisabledReason = 'SEM_CHAVE'`.
- **Testes.** `npm test` (Vitest) roda offline: o setup bloqueia qualquer acesso à rede. Os testes de integração com Postgres só rodam com `RUN_DB_TESTS=1` (banco em `DATABASE_URL_TEST` ou `DATABASE_URL`).
- **Lint.** O ESLint não está configurado no projeto; `npm run lint` (`next lint`) abre o assistente interativo de configuração. A verificação usada foi `npm run build` + `npm test`.

### 8.3 Registro da Etapa 2

Spec completa em `.kiro/specs/dashboards/` (requisitos, design e tarefas). Decisões confirmadas:

- **Rotas novas, não abas:** `/paineis` (hub), `/paineis/unidades/[code]` e `/paineis/membros/[userId]`. A página do departamento ganha só o link "Ver painel".
- **Atrasada** = aberta (TODO/IN_PROGRESS) com prazo em dia anterior a hoje (fuso de São Paulo). Vencendo hoje não é atrasada; canceladas não contam em nada.
- **`Task.completedAt`:** nova coluna, com backfill a partir de `updatedAt` para as tarefas já concluídas (migração `20261010000000_paineis`). "Concluídas no período" não muda quando alguém edita uma tarefa antiga.
- **Períodos:** 7/30/90 dias ou "todo o período" (padrão 30). Afeta só concluídas, solicitações concluídas e conversão; abertas, atrasadas, cards por fase e leads por status são sempre a foto atual.
- **Taxa de conversão** por coorte de criação: leads criados no período que viraram card ÷ leads criados no período que já saíram de `RAW` (o `ProspectLead` não tem data de conversão).
- **Solicitações só em departamento** (`CrossDeptRequest` não tem setor). No painel de membro: solicitações em que a pessoa é responsável.
- **Resumos por membro** seguem o `progressScope`: só aparecem as linhas que o usuário pode ver naquela unidade (Assessor vê só a própria; Gerente de Setor não vê linhas no painel do departamento).
- **Gerente de Departamento com escopo total** sobre os membros do seu departamento, inclusive cards/tarefas em setores dos quais ele não participa (sem limitar pelo `canViewUnit`).
- **Inativos** não aparecem no hub nem nos resumos, mas o painel da conta desativada continua acessível pela URL para quem tem escopo.
- **Página inicial** (`app/page.tsx`) inalterada; só a navegação ganha "Painéis".
- **Desempenho:** agregação no banco (contagens/agrupamentos), sem carregar registros inteiros.
- **PR** com base `etapa-1-minerador` (as PRs das Etapas 0 e 1 ainda não foram mergeadas); retargetar para `main` depois.

Pontos operacionais:

- **Prazo pela data UTC.** O dia do prazo é a parte de data em UTC de `dueDate` (`dueDayKey`), tratada como data sem horário (a hora gravada não altera o dia). Ler no fuso de São Paulo jogaria prazos gravados à meia-noite UTC para o dia anterior. Já "hoje" e as janelas de período usam o fuso de São Paulo.
- **Horário de verão histórico.** Em dias antigos de início do horário de verão a meia-noite local não existe; `startOfSaoPauloDay` devolve o primeiro instante do dia (01:00 local) em vez de cair no dia anterior.
- **Testes.** `npm test` roda offline. Os testes de integração (`tests/dashboards/integration/`) só rodam com `RUN_DB_TESTS=1`; eles aplicam `prisma migrate deploy` e criam/apagam linhas, então use um banco descartável em `DATABASE_URL_TEST` (sem ela, caem no `DATABASE_URL` do `.env`). Exemplo: `RUN_DB_TESTS=1 DATABASE_URL_TEST=postgres://... npm test`.

### 8.4 Registro da Etapa 3

Spec completa em `.kiro/specs/lead-miner-enrichment/` (requisitos, design e tarefas). Migração `prisma/migrations/20261015000000_lead_miner_enrichment`.

**Decisões confirmadas:**

- **Google Places.** Cache_Google válido por 30 dias; só o Place_ID fica guardado em definitivo. A triagem recebe o Nome_Exibicao e o link do Google Maps, nunca o telefone/site vindos do Google. Rede = o mesmo Nome_Normalizado em 3 ou mais lugares do Google; a poda roda no fim da descoberta. `MISTA` é a fonte padrão; com o Google indisponível, cai para `OSM`.
- **PageSpeed.** Só a nota de desempenho abaixo de 50 (Desempenho_Ruim) afeta o score: +7 pontos na presença digital, com `Versao_Score` 2. Análises `Versao_Score` 1 (Etapa 1) não são recalculadas. O PageSpeed roda em paralelo com a IA.
- **CNPJ.** CNPJ alfanumérico (formato vigente a partir de julho/2026) é validado; a BrasilAPI pode ainda não responder para ele. Um CNPJ de outra UF não é aplicado automaticamente (vira CNPJ_Candidato `UF_DIVERGENTE`). A razão social é guardada mas **nunca** enviada ao Gemini; QSA, e-mail e telefone da Receita não são guardados.
- **Reanálise** por empresa, sob demanda, com lease atômico (barra nova reanálise se a última análise tem menos de 10 minutos ou se outra está em curso).

**Variáveis de ambiente** (documentadas no `.env.example`; chaves só no servidor, enviadas no cabeçalho `x-goog-api-key`, nunca em URL/erro/log):

- `GOOGLE_PLACES_API_KEY` (vazia → Google Places indisponível, cai para OSM).
- `PLACES_MONTHLY_LIMIT` (padrão 1.000) e `PAGESPEED_MONTHLY_LIMIT` (padrão 5.000).
- `PAGESPEED_API_KEY` (vazia → PageSpeed usa a cota reduzida do Google, com aviso na Tela_Minerar).
- Gemini: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_MONTHLY_LIMIT` (já da Etapa 1).

**Cotas** por provedor no `ApiUsage` (`places`, `pagespeed`, `gemini`), reservadas por requisição (inclusive nas retentativas); esgotou → o serviço fica indisponível no mês.

**Termos do Google:** cache de 30 dias, purga oportunista (sem agendador nesta etapa); nenhum Conteudo_Google aparece no Leaflet nem no CSV (só coordenadas/campos próprios + "Link Google Maps"); Conteudo_Google expirado é omitido de toda resposta e tela mesmo antes da purga; a Atribuicao_Google ("Google Maps", `translate="no"`) acompanha o conteúdo exibido.

**Limitações conhecidas:**

- O limitador da BrasilAPI (1 req/s) é por processo; com várias instâncias no Cloud Run a taxa agregada pode passar disso.
- A purga do Cache_Google é oportunista; o agendamento externo (Cloud Scheduler) fica para a Etapa 4.
- A BrasilAPI pode não responder a CNPJ alfanumérico enquanto não suportar o novo formato; o CNPJ é mantido sem Dados_CNPJ.
- Com PageSpeed habilitado, cada empresa reserva ~42 s de margem no Lote, então cabem cerca de 3 empresas por passo de 50 s.

**Pontos operacionais:**

- **Fuso no lease da reanálise.** `CompanyAnalysis.createdAt` e `Company.reanaliseAte` são `timestamp` sem fuso; comparar com `now()` (timestamptz) é sensível ao fuso da sessão do Postgres. O lease usa cortes UTC naïve calculados no processo (`naiveUtc`), não `now()`. Bug pego pelos testes de integração com `RUN_DB_TESTS=1`.
- **PR encadeado** com base `etapa-2-paineis` (as PRs das Etapas 0–2 ainda não foram mergeadas); retargetar para `main` depois.
- **Testes.** `npm test` roda offline (sem rede e sem chaves). Integração: `RUN_DB_TESTS=1 npx vitest run tests/lead-miner/integration tests/lead-miner-enrichment/integration` num banco descartável; cobre a migração, o Portao_Uso de `places`/`pagespeed`, a unicidade de CNPJ e a concorrência da reanálise.

### 8.4.1 Ajustes pós-etapa 3

Cinco ajustes feitos na branch `etapa-3-melhorias` depois da Etapa 3, sem spec própria (um commit `[kiro] T<n>: ...` por ajuste). Migrações novas, todas aditivas: `20261016000000_mining_run_cancelada`, `20261017000000_company_tem_contato`, `20261018000000_company_avaliacao`. Ordem em que foram feitos: T1, T2, T4, T3, T5.

Depois da revisão desses cinco ajustes vieram correções (P1–P4, commits `[kiro] P<n>: ...`), com mais duas migrações aditivas, criadas depois das anteriores e **sem editar nenhuma existente**: `20261019000000_mining_run_avaliacao_iniciada` (P3) e `20261020000000_tem_contato_whitespace` (P4). Resumo:

- **P1 — Proteção do banco de desenvolvimento.** Testes de integração só rodam contra um banco cujo nome termina em `_test` (`scitec_test`), via `TEST_DATABASE_URL` (nunca `DATABASE_URL`); `npm run test:int`. `assertTestDatabase` (`tests/support/assert-test-db.ts`) está em todos os testes de integração e nos scripts destrutivos; o seed (`prisma/seed-guard.ts`) exige banco `*_test` ou `SEED_CONFIRM_DB=<nome>`. Inventário das operações destrutivas no `docs/HANDOFF.md`.
- **P2 — Parar interrompe a descoberta em voo.** Ver T1.
- **P3 — Avaliação automática no servidor.** Ver T5.
- **P4 — Uma só regra de contato.** Ver T4.

**T1 — Parar mineração**

- Status novo `CANCELADA` e rota `POST /api/tools/lead-miner/runs/[id]/cancel`. Idempotente (repetir devolve 200), 404 se não existe, 409 se a mineração já terminou (`CONCLUIDA`/`ERRO`).
- Permissão no servidor, compondo helpers que já existem em `lib/permissions.ts` (`canUseNegociosTools` + `canAssignLeads`): quem iniciou, gerência de Negócios e Presidência/Vice. A matriz em `lib/permissions.ts` não foi alterada.
- Botão "Parar" com confirmação nas telas Minerar e Minerações, visível em `PENDENTE` (descoberta) e `EM_ANDAMENTO`. O card mostra "Cancelada (N de M processados)".
- O cancelamento vale no banco (fonte da verdade) e aborta as requisições da análise em curso (`AbortSignal` em site, PageSpeed, BrasilAPI e Gemini) na instância que recebeu o pedido; outras instâncias percebem por um vigia de 1,5 s. Análise abortada **não** é gravada (nem como falha). Empresas e análises já salvas ficam.
- A **descoberta** também é interrompida em voo (P2): o `AbortSignal` da mineração chega às requisições de Nominatim, Overpass e Google Places (além do timeout de cada uma), interrompe a espera entre retentativas e não reserva nova cota. Cancelar durante a descoberta deixa a mineração `CANCELADA` sem erro; o que já foi salvo permanece. O aborto imediato vale na instância que recebeu o pedido de cancelamento; em outra instância, o vigia do banco (1,5 s) e a checagem do status entre nichos/páginas fazem o papel de fallback.

**T2 — Localização em cascata UF → Cidade → Bairro**

- Campos na ordem UF, Cidade, Bairro; cada um só habilita depois do anterior; trocar a UF limpa cidade e bairro, trocar a cidade limpa o bairro. UF continua sendo o `<select>` com as 27 UFs (estática). Cidade e Bairro são comboboxes acessíveis (teclado, `aria-*`), com busca sem acento e sem diferenciar maiúsculas.
- Cidades: `GET /api/tools/lead-miner/localidades/cidades?uf=` consulta o servidor do IBGE (`https://servicodados.ibge.gov.br/api/v1/localidades/estados/{UF}/municipios?orderBy=nome`). Bairros: `GET .../localidades/bairros?uf=&cidade=` geocodifica a cidade no Nominatim (mesmo limitador de 1 req/s) e lista `place=suburb|neighbourhood|quarter` no Overpass.
- Cache **em memória do processo**: cidades 24 h (falha 60 s), bairros 7 dias (falha 2 min). Não há tabela nova. Bairros só são buscados depois que a cidade é confirmada (escolha, Enter ou sair do campo) e não são buscados para cidade que o IBGE não lista.
- Lista vazia ou falha (IBGE/OSM fora do ar, timeout) nunca bloqueia: as rotas respondem 200 com `indisponivel` e o campo vira digitação livre. UF inválida é rejeitada no servidor. Mensagens de validação e o aviso "bairro já minerado em DD/MM" foram mantidos.
- Limitação: a cobertura de bairros no OpenStreetMap varia muito (cidades pequenas costumam voltar vazias); o cache é por instância.

**T4 — Abas "Com contato" / "Sem contato"**

- `temContato` = telefone **ou** WhatsApp **ou** e-mail **ou** Instagram. Coluna persistida `Company.temContato`, mantida por um **trigger do Postgres** (`BEFORE INSERT OR UPDATE`); assim nenhum ponto de escrita precisa lembrar de recalcular. A migração faz o backfill e cria o índice `(temContato, scoreFinal DESC)`.
- **Onde mora a regra (as duas partes devem mudar juntas):** (1) a função SQL `company_set_tem_contato()`, criada em `prisma/migrations/20261017000000_company_tem_contato` e redefinida em `20261020000000_tem_contato_whitespace` (a mais recente que a altera); (2) a função TypeScript pura `temContato()` em `lib/leads/contact.ts` (`computeTemContato` é o nome antigo, mantido como alias). Para mudar a regra: migração **nova** com `CREATE OR REPLACE FUNCTION` + backfill, mais a função TS; migrações antigas não se editam. O teste `tests/lead-miner-enrichment/integration/tem-contato-trigger.int.test.ts` (só em `scitec_test`, `npm run test:int`) insere casos com vazio, espaços, tabs, quebras de linha, Unicode e nulos e confirma que banco e função coincidem.
- **Correção P4:** a versão de 20261017 usava `btrim(x)`, que só remove espaços, enquanto o TypeScript usava `trim()` (remove tab, quebra de linha e espaços Unicode). Um telefone `"\t"` era "com contato" no banco e "sem contato" no TS. Agora as duas pontas descartam exatamente espaço, `\t`, `\n`, `\r`, `\f`, `\v` (`CONTACT_BLANK_CHARS`); espaços Unicode (NBSP, largura zero) contam como conteúdo nos dois lados. O novo trigger foi conferido apenas por teste unitário do SQL e por `tsc`; o teste de integração **ainda não foi executado**.
- Fontes de contato: `telefone` e tags OSM (`whatsappOsm`, `instagramOsm`, novo `emailOsm`), mais os snapshots `temWhatsapp`/`temInstagram` da análise. **E-mail só vem da tag OSM** `contact:email`/`email`; não há extração de e-mail do site nesta entrega. Empresas já gravadas só ganham `emailOsm` quando forem reencontradas.
- O telefone do Cache_Google não é guardado na empresa (vale 30 dias); por isso a consulta (`contatoWhere`) também conta o telefone do Cache_Google **ainda válido**, e "Sem contato" é o complemento exato. Todo lead cai em exatamente uma aba.
- Filtro `contato=com|sem` em `GET /companies`, `/companies/map` e `/companies/export` (sem o parâmetro, a API não restringe). A Tela_Ranking sempre o envia, com "Com contato" como padrão; CSV e mapa seguem a aba. `GET /companies` devolve `contatoCounts {com, sem}` calculados com os demais filtros ativos (a aba em si não entra na contagem).

**T3 — Resultados progressivos**

- As duas fases já existiam na pipeline: a descoberta grava cada empresa (com telefone e tags de contato) assim que a encontra, e a análise grava cada empresa ao terminar. O que mudou foi a tela.
- Com `?runId=` de uma mineração `PENDENTE`/`EM_ANDAMENTO`, a Tela_Ranking consulta `GET /runs/[id]` a cada 3 s (pausa com a aba oculta), recarrega a lista sem piscar, ordena por **mais recentes** (`ordem=recentes`, por `updatedAt`) e mostra o selo "analisando…" no lugar do score. Ao terminar, volta à ordem por score. Painel com contadores ao vivo: encontradas, com contato, analisadas (`comContato` novo em `GET /runs/[id]`).
- Nova coluna "Contato" na lista (telefone + WhatsApp/Instagram/E-mail conhecidos desde a descoberta). O card de progresso ganha o link "Ver resultados ao vivo".
- Limitações: "mais recentes" é por atividade (`updatedAt`), não por data de descoberta; empresa que já tinha análise antiga mantém o score anterior até a nova ser gravada; cada aba aberta faz 2 consultas a cada 3 s.

**T5 — Avaliação básica dos "Sem contato"**

- Campos novos em `Company`: `avaliacaoResumo`, `sugestaoAcao`, `avaliadoEm`, `fonteAvaliacao` (`IA` | `REGRA`). Aparecem na aba "Sem contato" (coluna "Avaliação") e na Ficha ("Avaliação básica").
- Gemini em **lote** (até 10 leads por chamada), uma reserva no `ApiUsage` (`gemini`) por chamada, respeitando `GEMINI_MONTHLY_LIMIT`; timeout de 20 s por chamada; prompt em português; resposta validada com zod (item inválido cai em regras só para ele). Ao Gemini vão apenas nome próprio, nicho, bairro/cidade, site, HTTPS e nota de desempenho; nenhum conteúdo do Google Places entra no prompt nem no texto guardado.
- Sem chave, sem cota, timeout ou resposta inválida: texto de reserva por regras determinísticas, rotulado "Avaliação por regras (sem IA)". Nunca quebra a mineração.
- Automático ao fim da mineração, **disparado pelo servidor** (P3) na requisição de lote que a deixa `CONCLUIDA`, uma única vez (marca atômica `MiningRun.avaliacaoIniciadaEm`, migração `20261019000000`), até 30 leads por mineração e sem reavaliar quem já tem `avaliacaoResumo`. O restante, e qualquer lead avaliado só por regras, pode ser avaliado pelo botão "Avaliar" (`POST /companies/evaluate`, até 30 por clique; o servidor só avalia quem está mesmo em "Sem contato"). `POST /runs/[id]/evaluate` permanece como retentativa manual.
- Limitações: a mineração em si é dirigida pelo navegador do autor (sem worker), então a avaliação automática só dispara quando o lote final chega; se esse lote consumir quase todo o orçamento de 60 s, não sobra tempo para a IA e os leads ficam pendentes (nada é gravado por regras nesse caso; use o botão); o teto de 30 conta leads avaliados desde o início da mineração (`avaliadoEm >= createdAt`), inclusive os avaliados pelo botão.

**Limitações conhecidas e pendências dos ajustes**

- **Descoberta só aborta com sinal.** "Parar" interrompe a requisição em voo (Nominatim, Overpass, Google Places) e a espera entre retentativas somente na **mesma instância** que recebeu o pedido (registro em memória `runId → AbortController`). Em multi-instância o aborto depende do fallback no banco: o vigia de 1,5 s e a checagem do status entre nichos/páginas; até lá a requisição em voo na outra instância termina e seu resultado é descartado. Requisições já concluídas e gravadas não são desfeitas.
- **Cache em memória por processo.** Cidades (IBGE, 24 h) e bairros (OSM, 7 dias), os limitadores de taxa (Nominatim, BrasilAPI) e o registro de aborto são por instância; com várias instâncias o cache se repete e o limite de 1 req/s pode ser excedido no agregado. Mover para o banco ou fixar `max-instances=1` é decisão da Etapa 4.
- **A mineração depende do navegador do autor.** Não há worker nem cron: descoberta e análise avançam por `POST /discover` e `POST /batch` chamados pela tela aberta. A avaliação automática dos sem contato é do servidor (P3), mas só dispara quando o lote final chega; se esse lote consumir quase todo o orçamento de 60 s, os leads ficam sem avaliação (o botão "Avaliar" cobre). Reestruturar a pipeline para rodar sem navegador **não** foi feito.
- **Migrações com data futura — NÃO renomear sem confirmar.** As migrações `20261015000000_lead_miner_enrichment`, `20261016…`, `20261017…` e `20261018…` (e as posteriores `20261019…` e `20261020…`) usam datas à frente do calendário, contra a regra de `AGENTS.md` (data real do dia). Renomear uma migração já aplicada quebra os bancos que a aplicaram (o Prisma a trata como migração nova/ausente). Só renomear **depois que o dono confirmar que nenhum banco compartilhado (homologação, produção, banco de outro membro) as aplicou**; antes do primeiro deploy é seguro, depois não.
- **E-mail do site (LGPD) pendente de decisão do dono.** Hoje o e-mail de contato vem só da tag OSM `contact:email`/`email`. Extrair e-mail do HTML do site e guardá-lo exige decidir sobre dado pessoal (base legal, retenção, exposição na UI/CSV). Nada foi implementado.
- **Testes de integração não foram executados** nesta rodada (nem em `scitec_test`): as mudanças neles e o teste do trigger foram validados só por `tsc`. Rode `npm run test:int` num `scitec_test` antes de confiar.
- **Migrações 20261019 e 20261020 não foram aplicadas** a nenhum banco pelo agente; aplique com `npx prisma migrate deploy`. Enquanto a 20261019 não for aplicada, consultas a `MiningRun` falham (coluna ausente) e a avaliação automática é ignorada com log.

### 8.5 Registro da Etapa 4

Branch `etapa-4-deploy`, criada a partir de `etapa-3-melhorias` (ainda não mergeada; o PR tem essa branch como base). Sem spec. **Entrega só arquivos e guias**: nada foi implantado, nenhum recurso de nuvem foi criado, nenhum comando `gcloud`/`terraform` foi executado e nenhum segredo real foi usado. Texto do PR: `docs/PR-ETAPA-4.md`.

**O que foi entregue**

| Tarefa | Entrega |
|---|---|
| D1 Build de produção | `output: 'standalone'`; `Dockerfile` multi-stage (`deps` → `build` → `runner`, mais o alvo `migrator`), usuário não-root (`node`), `NODE_ENV=production`, porta por `PORT`, `HOSTNAME=0.0.0.0`; `.dockerignore` (barra `.env*`, `node_modules`, `.next`, `.git`, `tests`); `GET /api/health`; `binaryTargets = ["native", "debian-openssl-3.0.x"]` no Prisma. |
| D2 Variáveis e segurança | `docs/DEPLOY-VARIAVEIS.md`; `lib/env.ts` + `instrumentation.ts`: na subida em produção o servidor valida o ambiente e, se faltar algo obrigatório ou houver `DEV_LOGIN=true`, imprime a lista (só nomes, nunca valores) e sai com código 1; `.env.example` com notas de produção. |
| D3 Banco e migrações | `docs/DEPLOY-BANCO.md`: Neon `aws-sa-east-1`, URL com pooler para o app e URL direta para migrações, job de migração fora do startup, checklist de renomear as migrações de data futura. |
| D4 Cloud Run | `docs/DEPLOY-CLOUD-RUN.md`, `cloudrun.service.yaml` (só placeholders e referências a segredos) e `cloudbuild.yaml`. |
| D5 Guia do Presidente | `docs/DEPLOY-GUIA-PRESIDENTE.md`, em português simples, com o que só ele pode fazer. |
| D6 CI | `.github/workflows/ci.yml`: `npm ci`, `prisma generate`, `tsc --noEmit`, `npm test` (offline) e `npm run build`; sem segredos e sem banco. |

**Decisões**

- **Imagem:** `node:24-bookworm-slim` (Node 24 é o LTS ativo; o Node 20 está em fim de vida). Debian 12 traz OpenSSL 3, por isso o alvo do Prisma é `debian-openssl-3.0.x`. A imagem instala `openssl` e `ca-certificates` (não vêm na variante slim).
- **Standalone:** verificado numa cópia do projeto **sem `.env`**: o build passa, o servidor sobe, e o engine do Prisma para Debian entra no `.next/standalone` (rastreado pelo Next sem configuração extra).
- **Validação de ambiente:** feita por `instrumentation.ts`, que no Next 14 exige `experimental.instrumentationHook`. Não roda no `next build` (`NEXT_PHASE`) nem em desenvolvimento. Verificado numa cópia sem `.env`: sem variáveis o processo sai com código 1; com `DEV_LOGIN=true` também. `AUTH_TRUST_HOST` não é necessário porque `auth.config.ts` já tem `trustHost: true`.
- **DEV_LOGIN em produção:** sem brecha encontrada (`auth.config.ts` exige `NODE_ENV === 'development'`; o `signIn` nega o provedor; `/api/dev/users` responde 404). Camada extra: `lib/env.ts` recusa `DEV_LOGIN=true` e recusa `NODE_ENV` diferente de `production` quando `K_SERVICE` (Cloud Run) existe.
- **Chaves só no servidor:** o código não usa `NEXT_PUBLIC_*`; o bundle do cliente não contém os nomes das chaves (só os nomes `AUTH_GOOGLE_ID/SECRET` numa mensagem de ajuda da tela de login).
- **Migrações:** job separado (`prisma migrate deploy`) com a URL **direta**; o schema não ganhou `directUrl` (o job recebe a URL direta na própria `DATABASE_URL`). As migrações existentes não foram renomeadas nem editadas.
- **Cloud Run:** `max-instances = 1` no nível do serviço (limitador do Nominatim por processo, PLANO 8.2; cancelamento em memória sempre acha a instância); **cobrança por requisição** e `min-instances = 0`, porque a avaliação automática roda **dentro** da requisição do lote final (`await`), não em segundo plano; timeout de requisição de 300 s (um passo de descoberta pode passar de 3 min se o Overpass estiver lento); sonda de inicialização TCP.
- **Custo (ordem de grandeza, preços Tier 1; São Paulo é Tier 2 e custa mais):** ~US$ 0–5/mês com `min-instances = 0`, ~US$ 13 + uso com `min-instances = 1`, ~US$ 52 com instância sempre ativa.
- **Domínio:** o mapeamento de domínio do Cloud Run está em preview e indisponível em `southamerica-east1`; para domínio próprio use balanceador de carga HTTP(S) global. Firebase Hosting à frente é desaconselhado (relatos de que só repassa o cookie `__session`, o que quebraria o Auth.js; não verificado na documentação atual). Sem domínio próprio, o endereço `run.app` funciona.

**O que depende de pessoas**

| Quem | O que |
|---|---|
| **Presidente** (`DEPLOY-GUIA-PRESIDENTE.md`) | Projeto GCP na organização `scitecjr.com`; faturamento; orçamento e alertas; tela OAuth **Interna**; cliente OAuth com o URI de produção; chaves de API restritas por API e com cota diária; conta e projeto no Neon; segredos direto no Secret Manager; decidir o endereço; dar e retirar o acesso temporário da pessoa técnica. |
| **Pessoa técnica** (`DEPLOY-CLOUD-RUN.md`, `DEPLOY-BANCO.md`) | Construir as imagens (Cloud Build), criar contas de serviço, permissões por segredo, job de migração, serviço, verificação pós-deploy. |
| **Dono do repositório** | Autorizar a mudança de **uma linha** no `middleware.ts` que torna `/api/health` pública (sem ela o endpoint responde 401 a quem não tem sessão, e sondas HTTP/monitores externos não funcionam); decidir sobre **renomear** as migrações `20261015`–`20261020` (só se nenhum banco compartilhado as aplicou); decidir o **e-mail do site (LGPD)**; revisar os caminhos do CODEOWNERS tocados (`.github/`, `prisma/`). |

**Não verificado**

- `docker build` **não foi executado** (Docker não está instalado nesta máquina): o Dockerfile foi validado por simulação do build (cópia sem `.env`, `npm run build`, servidor standalone, engine do Prisma), não pela imagem.
- O workflow do GitHub Actions não rodou no GitHub (os mesmos passos foram executados localmente: `tsc`, 191 arquivos / 1234 testes offline).
- Nenhum teste de integração foi executado (só com `npm run test:int` em `scitec_test`).
- As migrações `20261019` e `20261020` não foram aplicadas a nenhum banco.
- Preços e limites citados nos guias vêm de documentação consultada em outubro de 2026; confirme na calculadora e nos consoles antes de decidir.

### 8.6 Revisão de acesso

Relatório completo em `docs/AUDITORIA-ACESSO.md` (inventário de páginas e rotas, achados, decisões pendentes). Branch `etapa-5-revisao-acesso` (a partir de `etapa-4-deploy`). Sem specs.

- **Laço ao deslogar (L-01).** Causa: o cliente decide "logado" pelo `/api/me` (banco) e o servidor pelo cookie; o `logout()` limpava o perfil antes do cookie sumir, o efeito-guarda mandava para `/login` e o `/login` devolvia para `/`. O mesmo ocorria com `/api/me` 500 ou usuário sem registro. Correção em `contexts/ProfileContext.tsx` (`endSession` único, sem limpar o perfil, libera nova tentativa se falhar) e `app/login/page.tsx` (só redireciona se o usuário da sessão existe no banco). `middleware.ts`, `auth.ts` e `auth.config.ts` **não** mudaram.
- **Acesso fechado:** `GET /api/tools/pricing` passou a exigir Negócios/Presidência (A-01); `POST /api/requests` só aceita `linkedCardId` de unidade que o solicitante enxerga (A-04); o último acesso (`lastLoginAt`) só vai para o próprio, a Presidência e o Gerente do departamento (A-05, novo `canSeeLastLogin` em `lib/permissions.ts`).
- **Exibição:** prazos de tarefas e solicitações apareciam com um dia a menos em São Paulo; agora usam a data gravada (A-06, `formatDueDate`).
- **Decisões do dono pendentes:** D-01 a D-08 em `docs/AUDITORIA-ACESSO.md` (403 × 404, diretório de pessoas, vínculos de tarefa, ordem de validação em `hierarchy`, página de precificação, dados individuais no painel de unidade, prazo com hora, `/api/health` pública).
- **Testes novos (offline):** `tests/auth/` (middleware real com JWT assinado; harness de login/logout), `tests/access/` (matriz de 12 personas × 43 rotas; dados da pessoa) e `tests/dashboards/f5-numeros-e-acesso.test.ts` (repositório Prisma real + duplo em memória). `vitest.config.ts` ganhou `server.deps.inline: ['next-auth']` para rodar o middleware real.
- **Não verificado:** comportamento do roteador do Next no navegador (o harness simula o roteador e o `signOut`); contagens dos painéis em Postgres real; nenhum teste de integração rodou.

### 8.7 Revisão de design

Guia em `docs/DESIGN.md`, inventário em `docs/DESIGN-AUDITORIA.md`, roteiro de conferência manual em `docs/DESIGN-CHECKLIST.md`. Só apresentação: nenhuma rota de API, permissão, schema ou formato de dado mudou.

- **Fundação:** tokens semânticos no Tailwind (`primary`, `surface`, `border`, `fg`, `danger`, `warning`, `success`, `info`), `components/ui` (Button, Field, Input/Select/Textarea/DateInput, CurrencyInput, Modal/ModalFrame, Tabs, Badge, StatCard, EmptyState, PageHeader), tema escuro fixo (`darkMode: 'class'` + `dark` no `<html>`) e `color-scheme: dark`.
- **Estrutura:** navbar sem overflow (rótulos só com ícone abaixo de 1536px, chip do usuário truncado com tooltip), container único por página, título por rota (`<Página> · SciTec Jr. OS`), termo único **Solicitação**, nome de exibição da unidade (`unitName`), contagens com plural (`pluralize`).
- **Kanban:** colunas de mesma largura mínima e cabeçalho de altura fixa, tooltip nos títulos, aviso de rolagem horizontal. "campos configurados" (definidos na fase) × "campos preenchidos" (valores do card, inclui fases anteriores): eram rótulos enganosos, não bug.
- **Modal do card:** `Modal` + `Field` + `Tabs`; todos os controles com caixa; calendário visível; valor em pt-BR (grava o mesmo texto); descrição que cresce; cor primária única; ícones lucide.
- **Resto do site:** controles com estilo único, modais com Esc/foco preso, rótulos ligados por `htmlFor`, emojis trocados por lucide, botões azuis para primário, contraste (`text-slate-500` → `400`, fonte mínima 11px).
- **Rodada 2:** menu com rótulos a partir de 1280px, padrão de página/estados em todas as telas, 13 modais em `Modal`, controles crus eliminados (guarda ampliada).
- **Guarda:** `tests/ui/design-guard.test.ts`.
- **Não verificado:** aparência no navegador (checklist para o dono); migração dos botões soltos para `Button` e dos badges/abas restantes (ver HANDOFF).

### 8.8 Funil: Diagnóstico, PDF da proposta, janela do card e "Abrir no Funil"

- **Diagnóstico (servidor).** Um card só avança além do Diagnóstico (Proposta, Fechado/Ganho...) se houver **progresso registrado**: todos os campos obrigatórios do Diagnóstico **e** ao menos **um campo do Diagnóstico preenchido** (texto só com espaços não conta). A regra (`evaluateDiagnosticGate`, `lib/validations.ts`) é aplicada em `PATCH /api/cards/[id]/move`, a única rota que muda a fase de um card, então vale para arrastar e soltar, janela do card e chamadas diretas. Também vale para quem **pula** a fase (Reunião → Proposta). Não vale para "Perdido" nem para movimentos para trás. Se o Diagnóstico não tem campos, a movimentação é recusada com a razão `NO_FIELDS` e a mensagem manda configurar um campo. A resposta 422 ganhou `diagnosticProgress` (fase, razão, campos) e a interface (modal de transição e janela do card) mostra o que falta. O fluxo de reunião (Reunião marcada → Diagnóstico, data da reunião) não mudou.
- **Funil de vendas novo** (botão "Criar funil de vendas" em Negócios): nasce com os campos padrão, inclusive "Conclusões do Diagnóstico" (`POST /api/pipes` aceita `fields` por fase).
- **PDF da proposta.** Não havia armazenamento de arquivos e o Cloud Run tem disco efêmero; por isso o PDF fica no Postgres, na tabela `CardAttachment` (coluna `BYTEA`, **um por card**, nunca em campo de texto), migração aditiva `20261111000000_card_attachments`. `GET/POST/DELETE /api/cards/[id]/attachment`: ver exige `canViewUnit` e anexar/substituir/remover exigem `canEditUnit` da unidade do card (o vínculo vem sempre do `id` da URL); o tipo é checado pelo **conteúdo** (`%PDF-`), limite de 10 MB (413), anexar só com o card na fase Proposta; download com `Content-Type: application/pdf`, `nosniff`, `Cache-Control: private, no-store` e CSP restritiva. Anexar e remover geram uma atividade no histórico do card. Armazenamento externo (bucket) fica como evolução se o volume crescer.
- **Janela do card.** Dois blocos em telas grandes: à esquerda identificação, fase, responsável, descrição e campos da fase; à direita anexo da proposta e histórico (rolável). Em telas menores empilha. As abas foram trocadas por seções com títulos.
- **Abrir no Funil.** O link usava `/?openCard=`, mas só `/pipe` lê o parâmetro. Agora abre `/pipe?openCard=<id>` em **nova aba** (`target="_blank"`, `rel="noopener noreferrer"`); `/pipe` mostra o funil que contém o card e o destaca/abre; card inexistente ou sem acesso mostra o aviso "Card não encontrado". Os links da precificação foram corrigidos igual.
- **Fora do escopo / observado.** Criar um card diretamente numa fase posterior ao Diagnóstico continua permitido (é o caso do motor de precificação, que cria o card em Proposta); a regra vale para **movimentar**. Testes: `tests/funnel/*` (regra, anexo, `/pipe?openCard`) e `tests/ui/*`.
- **Para usar:** aplique a migração (`npx prisma migrate deploy`) no banco; sem ela só o anexo de PDF falha.

---

### 8.8.1 Rodada 2 do funil: campos por etapa, janela de movimentação e funil horizontal

- **Campos padrão por etapa** (`lib/funnel-template.ts`, `SALES_TEMPLATE`): Reunião marcada (data, horário, participantes, objetivo, resultado), Diagnóstico (necessidade, problema/oportunidade, escopo preliminar, solução recomendada, conclusão), Proposta (valor, escopo, validade, data de envio; observações opcional), Fechado/Ganho (valor final, data do fechamento, responsável pela decisão; observações opcional), Perdido (motivo; concorrente e observações opcionais). Campos equivalentes já existentes não são duplicados (`aliases`). Funil novo nasce com o modelo; funis existentes recebem o modelo pelo botão "Aplicar campos padrão" (`POST /api/pipes/[id]/default-fields`, idempotente).
- **Regra de movimentação** (`lib/funnel-gate.ts`, aplicada em `PATCH /api/cards/[id]/move`): avançar exige os obrigatórios da fase de origem e das puladas; Ganho exige também os campos do destino e o PDF da proposta; Perdido exige só o motivo; voltar não exige nada. Mudança: Reunião → Diagnóstico agora exige todos os obrigatórios da Reunião, não só a data.
- **Janela de movimentação** (`PhaseTransitionModal`): mostra origem e destino, obrigatórios e opcionais, permite cancelar sem mover. Usa `dryRun: true` na mesma rota para consultar os requisitos sem gravar. Ganho e Perdido abrem a janela de conclusão ao entrar.
- **Funil horizontal (substituído na 8.8.2):** etapas lado a lado com cards em faixa horizontal. A disposição das etapas foi trocada por empilhamento vertical.
- **Não verificado no navegador com dados:** o banco de desenvolvimento não tem funis; o funil horizontal foi validado por testes e `tsc`/build, sem inspeção visual com cards reais.

### 8.8.2 Rodada 3 do funil: etapas empilhadas, PDF da proposta lido por IA

Spec em `.kiro/specs/funil-negocios/`. Sem migração nova (usa `CardAttachment` e os campos dinâmicos já existentes).

- **Layout.** Cada etapa é uma seção de largura total, empilhada de cima para baixo na ordem do funil. Os cards ficam lado a lado numa faixa horizontal com rolagem própria (`overscroll-x-contain`; a roda vertical continua rolando a página), com setas, degradês e aviso quando há cards fora da área visível. A seção inteira recebe o card solto. O modo "dividir pela largura" saiu. "Abrir no Funil" rola até o card destacado.
- **Campos.** O modelo padrão (`lib/funnel-template.ts`) já continha os campos pedidos; nada foi duplicado. Na Proposta, `proposal_value`, `proposal_scope`, `proposal_validity`, `proposal_sent_date` (equivalente: `presentation_date`) e `proposal_notes`.
- **Leitura do PDF por IA.** Fluxo: anexar o PDF (validação de tipo real, 10 MB e permissão, como antes) → `POST /api/cards/[id]/attachment/extract` lê o PDF salvo e **sugere** valores → a pessoa revisa/edita no formulário → confirma ("Salvar Alterações" nos detalhes, ou o botão da janela de movimentação). Nada é gravado pela extração.
  - Servidor: `lib/proposal-extraction.ts` (prompt fixo, `responseSchema`, validação por zod, datas só `AAAA-MM-DD` válidas, valor só numérico positivo), cliente `generateFromPdf` em `lib/leads/deps.ts` (PDF inline em base64, chave só no cabeçalho `x-goog-api-key`). Só o PDF e o prompt fixo vão ao Gemini: nenhum dado do card, do cliente ou da pessoa.
  - Anti-invenção: ausente ou incerto fica em branco com aviso ("Não encontrado no PDF" / "Sugestão da IA: confira"). Validade em prazo ("30 dias") não vira data: aparece só como orientação. Data de envio não explícita fica em branco e pede preenchimento.
  - Modelo: padrão `gemini-3.8-flash` (estável, aceita PDF e saída estruturada, conforme a documentação do Google em set/2026) só para essa leitura; `GEMINI_MODEL` prevalece sobre o padrão. O Minerador mantém o padrão dele. Mesma cota mensal (`GEMINI_MONTHLY_LIMIT`, `ApiUsage` `gemini`): cada leitura consome 1.
  - Sem IA (sem chave, cota esgotada, erro, timeout de 60 s ou resposta fora do schema): resposta 200 `status: 'unavailable'` com mensagem em português; o PDF fica salvo e os campos são preenchidos à mão. Nenhum erro técnico chega à pessoa.
  - Permissões: a rota exige `canEditUnit` da unidade do card, card na fase Proposta e PDF já anexado.
- **Janela de movimentação.** Proposta → Fechado/Ganho mostra primeiro o PDF (anexar, abrir, substituir, "Preencher com IA"), depois os campos da proposta para revisão, depois os de fechamento. A validação continua no servidor (`computeTransition`).
- **Limites conhecidos.** O PDF só pode ser anexado com o card já na fase Proposta; por isso a janela de "mover para Proposta" (vindo do Diagnóstico) não pede PDF: ele é anexado nos detalhes do card, já na Proposta. "Data de envio" segue obrigatória para avançar: se o PDF não a traz, a pessoa informa. A chamada real ao Gemini com PDF não foi exercitada (testes usam cliente simulado).

### 8.9 Reestruturação visual (tema claro, escuro e sistema)

Guia em `docs/DESIGN.md`. Só apresentação: nenhuma rota de API, permissão, schema ou formato de dado mudou; **sem migração**.

- **Direção.** Superfícies neutras (grafite no escuro, cinza claro com cartões brancos no claro), o roxo da marca (profundo no claro, violeta contido no escuro) só para ação primária, foco, seleção, links e estados ativos, cores semânticas para estados e cores próprias dos departamentos (petróleo, azul, laranja, magenta; nenhuma é violeta). Sem gradientes, brilhos, vidro ou sombras fortes.
- **Tokens.** Variáveis CSS em `app/globals.css` (`:root` e `.dark`) expostas em `tailwind.config.js`. As telas não usam mais cores da paleta do Tailwind (migradas ~2.660 ocorrências em 93 arquivos e depois ajustadas à mão onde o papel da cor mudou: navbar, funil, departamentos, estados).
- **Tema.** Preferência `light` | `dark` | sistema em `localStorage` (`scitec-theme`), script no `<head>` para não piscar, `ThemeProvider`, seletor no menu do perfil e no login, toasts acompanham o tema. Por dispositivo; sem banco.
- **Guarda.** `tests/ui/design-guard.test.ts` falha com paleta crua, branco/preto, hex em classe, gradiente fora da exceção e efeitos antigos; `tests/ui/theme-tokens.test.ts` confere os contrastes dos dois temas; `tests/ui/theme.test.tsx` cobre persistência, modo sistema e o script.
- **Não migrado / observado.** Avatares e cores de fase já gravados no banco mantêm o valor original (roxo em parte deles). A imagem da marca (`/brand/*`) não foi alterada. `.kiro/steering/scitec-sistema.md` ainda descreve o visual antigo (arquivo de configuração do Kiro, não alterado).

### 8.10 Registro da Etapa 9 (execução de projetos) — em andamento

Spec completa em `.kiro/specs/execucao-projetos/` (requisitos com decisões D-1 a D-50, design e tarefas). Branch `etapa-9-execucao-projetos`. Migração aditiva `prisma/migrations/20261205160857_execucao_projetos` (tabelas novas e colunas opcionais; nenhum índice parcial existente foi alterado). Detalhes operacionais e pendências técnicas em `docs/HANDOFF.md`.

**Decisões confirmadas** (resumo; texto completo no `requirements.md`)

- **Projeto e Card.** O Fechamento em GANHO (com Plano_do_Projeto confirmado) cria ou recupera, de forma idempotente, um Projeto por Card. Estados `AGUARDANDO_ALOCACAO`, `EM_ANDAMENTO`, `CONCLUIDO`, `CANCELADO`; "atrasado" é calculado, nunca gravado (D-1, D-22).
- **Etapas.** Sequência própria por projeto, uma etapa ativa por vez; liberar a próxima só a disponibiliza, e o gerente inicia confirmando a equipe. Alterar plano só em etapas não iniciadas; a Diretoria pode reabrir a última etapa concluída com justificativa, e a seguinte liberada volta a `PENDENTE`. Remover etapa futura com qualquer evento ligado a ela é recusado (409 `STAGE_HAS_HISTORY`; D-2, D-9, D-10, D-26, D-45, D-49).
- **Prazos.** Prazo original nunca muda; só muda por sugestão de um gerente aprovada pela Diretoria. Pendência do cliente pausa e, ao terminar, prorroga os prazos pelo tempo pausado (união dos dias, sem contar sobreposição duas vezes). Comparação por dia civil em America/Sao_Paulo (D-12, D-13).
- **Conclusão e valor.** Só a Diretoria de Projetos conclui. Exige valor final decimal (`^\d+(\.\d{1,2})?$`, aceita zero; 422 `FINAL_VALUE_REQUIRED`), congelado em `completedValue` e somado uma vez ao indicador, que não é faturamento (D-11, D-15, D-33, D-34, D-41).
- **Ganho comercial.** Reabrir ou cancelar o ganho só com Projeto `AGUARDANDO_ALOCACAO` (cancelado junto) ou `CANCELADO`; Ajuste de Valor até a conclusão (D-20).
- **Visibilidade.** Resumo para todo membro ativo; detalhe para a Diretoria, gerentes das unidades participantes (inclusive cobertura/delegação), equipe ativa e, somente leitura, Presidência e Vice. A equipe ativa é apagada na conclusão e no cancelamento (D-8, D-21, D-28).
- **Notificações.** Caixa interna sempre gravada na mesma transação; e-mail tentado depois do commit, até 5 tentativas e 10 s por tentativa, sem lembrete após sucesso. O autor da ação não é notificado (D-7, D-23, D-30, D-35).
- **Organização.** Gerência oficial única, uma pessoa em um departamento e vários setores, cobertura, delegação única ativa, papel da Diretoria de Projetos, nomeação pela liderança responsável, autorização por ação no servidor, falha fechada, sem cache: ver seção 4 (bloco "Gerência oficial, cobertura e delegação"). Gerência de vários departamentos fora do escopo (D-48).
- **Dados atuais** são de teste: nenhum histórico de execução é criado a partir deles e nenhuma limpeza foi feita (D-24).

**Rotas e arquivos principais**

- Rotas: `app/api/projects/**` (lista, resumo, detalhe, plano, proposta, equipe/início/conclusão/reabertura de etapa, sugestões de prazo, pendências), `app/api/notifications/**`, `app/api/org/roles/[code]/grant|revoke`, `app/api/units/[code]/manager` e `delegation`, `app/api/dashboards/execucao`. Falta `POST /api/projects/[id]/complete` e `/cancel` (tarefa 7.4).
- Núcleo: `lib/org/` (`graph.ts` puro, `load.ts`, `manager-service.ts`, `role-service.ts`, `labels.ts`), `lib/execucao/` (`project-engine.ts`, `deadlines.ts`, `status.ts`, `recipients.ts`, `notify.ts`, `inbox.ts`, `repository.ts`, `service.ts`, `ports.ts`, `views.ts`, `dashboard.ts`), `lib/permissions.ts` (única fonte; `org` opcional na `Person`).
- Interface: `app/projetos/page.tsx`, `components/execucao/` (`ProjectSummaryCard`, `StatusBadge`, `NotificationsDrawer`), item "Projetos" em `lib/navigation/config.ts`.

**Estado real (não declarar como concluído)**

- **Concluído:** modelo e migração (escrita), grafo organizacional, permissões com cobertura/delegação, serviço de gerência e de papéis, motor de etapas e prazos, notificações internas, rotas listadas acima, lista `/projetos`, sino de notificações.
- **Concluídas também:** 7.3 (plano, sugestões, pendências), 9.1, 9.2, 9.3 (`/projetos/[id]`) e 10.3 (painel de execução na interface).
- **7.4 (rotas de conclusão e cancelamento):** `POST /api/projects/[id]/complete` e `/cancel` existem; o valor final vem do Card pela porta real (`commercialCardValueReader`, ligada em `lib/execucao/route-deps.ts`), sem valor provisório. **Onda posterior:** 9.4, ações de etapa e projeto na interface. **Sem execução/pendentes:** testes 7.5, 7.6, 9.7; verificações finais e entrega (11.2, 11.3). Os testes de integração 4.10 (`tests/execucao/integration/manager-service.int.test.ts`) e 10.2 (`dashboard.int.test.ts`) foram escritos e compilam, mas não foram executados (ficam `skipped`).
- **D-50 implementado** com `withUnitOrg`/`withNegociosOrg`/`withAllUnitsOrg` em cards, pipes e fields, tasks, requests, tools/leads, lead-miner, audit, users e dashboards. Exceções reais: `/api/me` e `GET /api/units` fazem carga ampla da hierarquia; as páginas cliente de `app/paineis` usam `/api/me` só para orientar a navegação.
- **D-49 implementado:** `stagesHaveHistory` (`lib/execucao/repository.ts`) conta qualquer evento com `metadata.stageId`, inclusive `STAGE_RELEASED` e `STAGE_RELEASE_REVERTED` (testes em `tests/execucao/repository.risks.test.ts`).
- **Rotas com `stageId` na URL** (decisão de sugestão de prazo e encerramento de pendência): etapa que não corresponde à sugestão/pendência responde 404 com corpo `{ error }` (padrão `notFound`), antes de checar permissão.
- **Valor do projeto:** `ProjectSummaryDTO` não tem `completedValue`; a página de detalhe usa `predictedValue`, já preenchido com o valor congelado para projeto concluído.
- **Dependência da Spec do fluxo comercial (resolvida no código):** as portas da tarefa 6.1 (`PlanReader`, `CardValueReader`, `ProposalPdfReader` em `lib/execucao/ports.ts`) têm implementações reais em `lib/commercial/execucao-ports.ts`, ligadas em `lib/execucao/route-deps.ts`; o Fechamento comercial chama `createProjectFromCardPlan`. A tarefa 7.4 não está mais bloqueada. Segue não verificado com banco real.
- **Não verificado:** testes de integração 3.4, 6.5, 4.10 e 10.2 **não foram executados** (exigem `npm run test:int` com `TEST_DATABASE_URL` de banco `*_test`; 4.10 e 10.2 foram escritos e compilam, mas não foram executados); a migração `20261205160857_execucao_projetos` **não foi aplicada** em nenhum banco; e-mail real não existe (sem remetente concreto); aparência e acessibilidade no navegador.

**Pendências com o dono (não decididas)**

- **P-1 e-mail:** provedor, variável de ambiente e conteúdo. Sem decisão, `docs/DEPLOY-VARIAVEIS.md` **não** foi alterado e nenhum `EmailSender` concreto foi escrito (só `NoopEmailSender`; o e-mail fica `PENDENTE`).
- **P-6** (IA sugerir unidades, sequência e prazos a partir do PDF), **P-7** (de qual diretório sai a equipe, mínimo para iniciar), **P-8** (arquivo opcional da entrega: armazenamento, tipos, limite), **P-11** (quem recebe o sinal "é necessário designar alguém" com a unidade sem ninguém autorizado) e **P-14** (como a interface mostra e persiste o bloqueio por falta de pessoa autorizada): abertas, ver `docs/HANDOFF.md`.
- Limpeza dos dados de teste quando a aplicação for declarada pronta para uso real (D-24).

### 8.11 Etapa 10 — fluxo comercial e painel de Negócios (2026-12-10)

- **Branch:** `etapa-10-fluxo-comercial`, já existente. O lote 4 preserva as mudanças locais e não cria branch, commit, push, PR nem merge.
- **Escopo concluído offline:** regras comerciais por tipo de etapa; anexos de proposta por versão e documentos de diagnóstico ligados a reuniões; gate de RD/RP; plano confirmado; fechamento e reversão comercial; valores e histórico; rotas, permissões, interface e painel de Negócios. A rota antiga `app/api/cards/[id]/attachment/route.ts` foi removida sem apagar ou migrar linhas legadas de `CardAttachment`; essas linhas são dados de teste e não satisfazem o gate de PDF (D-59).
- **Decisões relevantes:** D-41 a D-76 estão registradas na Spec, incluindo o caminho de `NAO_CLASSIFICADA` para `GANHO` em funil misto (D-75, confirmada pelo dono). A rota encaminha a tentativa para validação comercial; o gate continua impedindo pular RD/RP oficiais. A Property 5 corresponde a R5.10–R5.11: Card criado diretamente na RP exige diagnóstico e reunião RD realizada ao concluir RP, nunca na saída da RD que esse Card não percorre.
- **Ajustes de fechamento:** plano confirmado relido e validado dentro da transação antes de criar o Projeto. Erros conhecidos corrigíveis retornam 422 com orientação específica mostrada na interface; exceções inesperadas continuam com mensagem pública genérica.
- **Verificações finais offline (Lote 5, 2026-12-11; substituem os totais antigos de 4.074 testes):** `npx tsc --noEmit` exit 0; `npm test` exit 0 com 370 arquivos passando e 20 ignorados (390), 4.087 testes passando e 160 ignorados (4.247); `npm run build` exit 0; `git diff --check` exit 0. O guarda de design passou dentro da suíte.
- **Integração (Lote 5, executada):** `npm run test:int` contra `scitec_test` (PostgreSQL 16 local; `.env.test` ignorado pelo git; `scitec_dev` não tocado): 19 arquivos passaram e 1 falhou (20); 148 testes passaram e 12 ignorados (160). Os 9 arquivos comerciais executaram, 78 testes aprovados (atomicidade 2, concorrência 4, fluxo-completo 5, anexos 8, reversão 11, plano-valores 12, reuniões-legado 14, dashboard 11, migration 11), incluindo as provas de concorrência, atomicidade do Fechamento e ocultar reunião (2.16). Única falha: `tests/lead-miner/integration/routes.int.test.ts` (precisa de usuários do seed; `scitec_test` está vazio; não é do fluxo comercial). A execução achou e corrigiu: versão do documento de diagnóstico, `runBatch` do minerador e o trigger de contato (nova migração aditiva `20261211201100_tem_contato_tab_vertical`; o dono deve confirmar o carimbo antes de qualquer banco compartilhado). Nada foi aplicado fora de `scitec_test`; seed e reset não foram rodados. Verificação manual no navegador: nenhuma.
- **Tarefas:** o estado vem das caixas em `.kiro/specs/fluxo-comercial-funil-dashboard/tasks.md` (não do indicador ao vivo da Kiro); o orquestrador marca os estados. Texto de entrega: `docs/PR-ETAPA-10.md` (nenhum PR criado). A Kiro não foi usada para sincronizar o estado e `tasks.meta.json` não foi editado manualmente.
- **Entrega e publicação:** o PR existente da Etapa 10 foi consultado anteriormente e consta como fechado/mesclado; nenhum PR novo foi aberto. O lote não cria commits nem publica mudanças. PT-2 da tarefa 7.12 permanece preservada para uma futura descrição de commit.

## 9. Pendências com o usuário

- O **Presidente** administra o Google Workspace. Na Etapa 4 ele precisa:
  - criar o projeto GCP dentro da organização `scitecjr.com`;
  - configurar o OAuth consent screen como **Internal**;
  - vincular a conta de faturamento com alerta de orçamento.

  Entregar a ele um guia passo a passo.
- O app de integração GitHub do Kiro precisa ter acesso a `Lauand49/Sistema-de-controle-interno` para permitir push/PR.
