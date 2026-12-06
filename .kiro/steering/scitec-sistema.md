---
inclusion: always
---

# Sistema Interno SciTec jr. — diretrizes do projeto

- O plano mestre de evolução do sistema está em #[[file:docs/PLANO-INTEGRACAO.md]]. Siga-o; ao concluir uma etapa, atualize a coluna "Status" da seção 8.
- Stack: Next.js 14 (App Router) + TypeScript + Tailwind + Prisma. Banco alvo: Postgres (Neon). Minerador de leads em TypeScript em `lib/leads/`.
- Acesso somente com e-mail `@scitecjr.com` (Google Workspace). Usuário de testes/bootstrap: `joao.vaz@scitecjr.com` (Presidente).
- Toda API deve verificar sessão e permissão **no servidor** usando `lib/permissions.ts` (fonte única da matriz de permissões). Nunca confiar em ids de usuário enviados pelo cliente.
- Identidade visual (vale para toda UI nova): roxo refinado da marca SciTec como cor principal (sem neon), temas **claro, escuro e do sistema**, cantos arredondados (`rounded-card`, `rounded-control`) com bordas discretas, ícones `lucide-react`, toasts `sonner`. Use só os tokens do Tailwind e `components/ui` (guia: `docs/DESIGN.md`); nada de `slate-*`/`purple-*`/`bg-white` nem cores fixas. Textos da interface em português.
- Buscas textuais no Prisma devem usar `mode: 'insensitive'`.
- Antes de entregar qualquer etapa: `npm run build` deve passar. Trabalhe em branch própria e abra PR para `main`.

## Adaptabilidade para outras EJs

- O sistema deve poder ser adaptado para EJs com estruturas, nomes e hierarquias diferentes. A SciTec jr. é a **primeira referência**, não um modelo obrigatório.
- Código de interface novo (navegação, painéis, filtros) não fixa listas de departamentos/setores da SciTec nem uma hierarquia organizacional. Ele consome as unidades, tipos, nomes e associações vindos dos dados (`/api/units`, perfil) e as regras de `lib/permissions.ts`. Use rótulos neutros ("Unidades") e deixe rótulos, ícones por unidade e agrupamentos em um arquivo de configuração, não dentro do componente.
- Valores específicos da SciTec (nomes, ícones, apelidos de rota) ficam em configuração com padrão genérico por tipo de unidade. Suporte multi-organização, telas administrativas de configuração e migrações de banco para isso **não** fazem parte do trabalho atual; só prepare o código para não precisar de reescrita depois.
- A identidade roxa, os temas claro/escuro e o estilo arredondado são preservados em qualquer adaptação visual.
