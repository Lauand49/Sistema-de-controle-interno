# Guia de design — SciTec Jr. OS
Identidade: interface sóbria de sistema interno (CRM, leads, tarefas, painéis), com **tema claro e tema escuro**, ícones `lucide-react`, toasts `sonner` e cantos moderados (`rounded-card` 12px, `rounded-control` 8px). Cinzas neutros (grafite no escuro, cinza claro suave no claro) e **o roxo como cor principal da marca SciTec jr.**, em versão refinada e sem neon: roxo profundo no tema claro e violeta contido no escuro. O roxo vale para ação primária, foco, seleção, links e estados ativos; o resto da tela é neutro. Cores semânticas consistentes para estados.

## Tema (claro, escuro, sistema)
- Três opções: **Claro**, **Escuro** e **Usar configuração do sistema**. Seletor: `components/ui/ThemeSelector.tsx`, no menu do perfil (rodapé da barra lateral) e na tela de login.
- **Persistência:** `localStorage`, chave `scitec-theme` (`light` | `dark` | ausente = sistema). É por navegador/dispositivo; não há tabela nem coluna no banco.
- **Sem flash:** `THEME_INIT_SCRIPT` (`lib/theme.ts`) roda no `<head>` antes da primeira pintura e põe a classe `dark`/`light` e `color-scheme` em `<html>`. O `<html>` usa `suppressHydrationWarning` por isso. `ThemeProvider` (`contexts/ThemeContext.tsx`) lê a preferência depois de montar, aplica mudanças na hora e acompanha `prefers-color-scheme` (e outras abas) no modo sistema.
- Calendário, seletores, campo de arquivo, caixas de seleção e barras de rolagem seguem o tema (`color-scheme`, `accent-color`, `::file-selector-button` e scrollbar em `app/globals.css`).
- Movimento reduzido: `prefers-reduced-motion` desliga transições e animações (`globals.css`).

## Tokens
Definidos como variáveis CSS em `app/globals.css` (`:root` = claro, `.dark` = escuro) e expostos como classes em `tailwind.config.js` (aceitam opacidade: `bg-surface-raised/60`). **Para mudar uma cor, edite `globals.css`.**
| Classe | Uso |
|---|---|
| `bg-surface` | fundo da página |
| `bg-surface-sunken` | áreas rebaixadas: trilhos, cabeçalhos de tabela, faixas de contexto |
| `bg-surface-raised` | cards, painéis, tabelas |
| `bg-surface-overlay` | modais, menus, popovers |
| `bg-surface-hover` | hover e item selecionado neutro; `bg-surface-input` = fundo de campos |
| `border-border` / `border-border-strong` / `border-border-control` | divisórias / ênfase / borda de campos (3:1) |
| `text-fg` / `text-fg-muted` / `text-fg-subtle` | texto principal / secundário / só desabilitado e placeholder |
| `bg-primary`, `hover:bg-primary-hover`, `text-primary-foreground` | ação primária: **roxo da marca** (claro `#6d28d9`, escuro `#7546e0`). No máximo uma por tela/modal |
| `text-primary-soft`, `bg-primary-subtle` | links, texto de destaque, aba ativa, seleção (claro `#5b21b6` / `#f2edfc`; escuro `#beaafa` / `#262042`) |
| `ring-focus` | anel de foco (`focus-visible:ring-2 ring-focus`) |
| `success`, `warning`, `danger`, `info` com `DEFAULT` / `-soft` / `-subtle` | sólido (texto branco) / texto e ícone / fundo suave |
| `dept-neg`, `dept-adm`, `dept-gente`, `dept-midias` com `-soft` / `-subtle` | identidade de departamento (nunca para ação primária) |
| `brand`, `brand-hover`, `brand-soft`, `brand-subtle` | tokens próprios do roxo da marca (`--brand*` em `globals.css`); `primary*` é o alias que as telas usam |
| `chart-1` a `chart-6` | séries de gráficos e dados |
| `bg-scrim/70` | fundo atrás de modais |
| `shadow-card`, `shadow-overlay` | elevação discreta / menus e modais |
## Regras de uso das cores
- **Só tokens.** Nada de `slate-*`, `purple-*`, `bg-white`, `text-black`, hex em `className`, `dark:` solto. A guarda (`tests/ui/design-guard.test.ts`) falha.
- **O roxo é a identidade da SciTec jr. e é só ação, foco, seleção, links e estado ativo.** Nunca em grandes áreas: fundos, cards e tabelas são neutros (no máximo `bg-primary-subtle` em item selecionado). Teal e verde **não** substituem o roxo: verde é `success`; departamento usa `dept-*` (nenhum violeta); estado usa `success`/`warning`/`danger`/`info`.
- **Sem neon:** gradiente, brilho e sombra colorida só em caso pontual e justificado; o padrão é cor sólida e sombra neutra discreta.
- **Nunca só cor:** estado vem com texto ou ícone (selo "Obrigatório", ícone de alerta, rótulo "pendentes").
- **Sem enfeite:** sem gradientes (exceção: degradê que indica mais cards na faixa do funil), brilhos, vidro/blur, sombras fortes. Elevação é a diferença entre as superfícies.
- Contrastes verificados por teste (`tests/ui/theme-tokens.test.ts`): texto 4,5:1 em todas as superfícies, `soft` sobre `subtle` 4,5:1, branco sobre sólidos 4,5:1, borda de campo e foco 3:1, nos dois temas.
- Dados do usuário (cor de fase do funil, avatar) são conteúdo, não tema: mantêm o valor gravado. Os padrões novos usam tons calmos.
## Componentes (`components/ui/`)
- `Button`: `primary` (ação principal da tela/modal, no máximo uma), `secondary` (cancelar, ações neutras), `ghost` (ações discretas), `danger` (excluir). Tamanhos `sm|md|lg`, todos com alvo ≥ 40px. `loading` desativa e mostra spinner. Botão só com ícone precisa de `aria-label`.
- `Field` + `Input` / `Select` / `Textarea` / `DateInput` / `CurrencyInput`: todo controle de formulário vive dentro de um `Field` (rótulo ligado, selo "Obrigatório", dica, erro). O estilo do controle é único (`CONTROL_CLASS`). `Textarea` cresce com o conteúdo (mín. 96px, máx. 320px). `CurrencyInput` mostra pt-BR e grava o mesmo texto de antes (ponto decimal).
- `Modal`: `role="dialog"`, foco preso, Esc fecha, trava rolagem, cabeçalho e rodapé fixos, corpo rolável.
- `Tabs`, `Badge` (tons), `StatCard`, `EmptyState`, `PageHeader`.
- Utilidades em `lib/ui/format.ts`: `cn`, `pluralize`, `formatBRL`, `normalizeDecimalInput`.

## Regras
- **Ícones**: somente lucide-react. Emoji só como conteúdo digitado pelo usuário.
- **Espaçamento**: múltiplos de 4px (`p-2`, `p-4`, `gap-3`...). Página: `max-w-7xl mx-auto px-4 sm:px-6 py-6`.
- **Títulos**: um `h1` por página (`PageHeader`), seções em `h2`. Nomes de unidade com `unitName()`, nunca o código.
- **Contagens**: número + unidade por extenso, plural correto (`pluralize`): "1 funil", "0 pendentes".
- **Termo**: "Solicitação" (não "Demanda").
- **Texto longo**: `truncate` + `title` (tooltip); nunca deixar a página rolar na horizontal.
- **Acessibilidade**: label em todo campo; `focus-visible` visível; alvos ≥ 40px; `aria-label` em botão de ícone; Esc fecha modal.
- **Estados**: vazio → `EmptyState`; carregando → texto "Carregando..." com `role="status"`; erro → mensagem em `danger` com ação de tentar de novo.
- **Tema nativo**: `color-scheme` por tema em `globals.css` (calendário e selects legíveis nos dois).

## Exemplo
```tsx
<Modal title="Nova solicitação" onClose={close} footer={<Button onClick={save} loading={saving}>Enviar</Button>}>
  <Field label="Título" required><Input value={t} onChange={(e) => setT(e.target.value)} /></Field>
  <Field label="Valor"><CurrencyInput value={v} onChange={setV} /></Field>
</Modal>
```

## Modais
Todo diálogo de formulário usa `Modal` (cabeçalho, corpo rolável, rodapé). Formulário dentro do corpo com `id`; o botão de envio fica no rodapé com `type="submit" form="<id>"`. `closeOnBackdrop={false}` em formulários, para não perder o que foi digitado.
`ModalFrame` (mesmo comportamento, visual próprio) só resta onde o desenho não é um diálogo central: `DiscardedLeadsDrawer` (painel lateral). `StopRunButton` mantém o próprio `alertdialog` (confirmação com foco no botão seguro, coberta por teste).

## Estados padrão (`components/ui/Display.tsx`)
`LoadingState` (`role="status"`), `EmptyState`, `ErrorState` (`role="alert"`, tom `danger` ou `warning`), `PageHeader` (único `h1`), `StatCard` (`tone`: default, success, warning, danger, info, primary). Painéis usam os mesmos via `DashboardStates`.

## Controles
`<input>`, `<select>` e `<textarea>` crus são proibidos fora de `components/ui` (teste de guarda). Exceções sem componente: `checkbox`, `radio`, `file`, `range`, `color`, `hidden`. Campo com rótulo: `Field` (ou `<label htmlFor>` + `id`); campo só com placeholder precisa de `aria-label`.

## Exceções documentadas (guarda em `tests/ui/design-guard.test.ts`)
| Onde | Exceção | Motivo |
|---|---|---|
| `app/tools/pricing/page.tsx` | emojis no texto da proposta | texto copiado para a área de transferência, é conteúdo |
| `CreateRequestModal`, `ClosedDealContractModal` | emoji na descrição enviada | vira dado salvo; o formato gravado não muda |
| `components/kanban/KanbanColumn.tsx` | degradê `from-surface-raised to-transparent` | indica cards fora da área visível na faixa horizontal |
Não há exceção de cor: departamentos e estados usam tokens.
## Links e botões
`Button` para ações; `ButtonLink` / `buttonVariants()` para navegação com cara de botão (nunca `<button>` dentro de `<a>`).

## Funil de Negócios
As etapas ficam empilhadas na vertical (seção de largura total por etapa, na ordem do funil) e os cards correm lado a lado numa faixa horizontal com rolagem própria (`overscroll-x-contain`, setas e degradês quando há mais cards). A seção inteira é a área de soltura.
## Navegação (barra lateral)
A navegação global fica numa **barra lateral à esquerda** (`components/navigation/Sidebar.tsx`, montada uma vez em `app/layout.tsx` por `AppShell`). `SciTecNavbar` virou só a barra superior da página: nome do funil, busca, atualizar, "Nova solicitação" e "Novo card", mais o botão que abre o painel lateral em telas pequenas. Não coloque destinos de navegação nela. O **sino de notificações** também fica nessa barra superior (não na lateral), com selo de não lidas.
- **Desktop (`lg`+):** aberta por padrão, com ícones e nomes. O botão do topo recolhe para uma faixa de ícones (`aria-label`, `title` e `aria-current` em cada item); a escolha fica em `localStorage` (`scitec-sidebar-collapsed`). Abaixo de `lg` abre como painel lateral (`ModalFrame`: `role="dialog"`, Esc, foco preso) e fecha ao navegar.
- **Hierarquia:** Início, Painéis, Projetos (`/projetos`, visível a todo membro ativo e inicialmente filtrado para projetos ativos; rótulo e ícone em `NavConfig`), Departamentos e Setores (grupos separados, limitados às unidades visíveis à pessoa), Tarefas, Solicitações (com selo de pendentes), Ferramentas (grupo, com os itens que a pessoa pode usar) e Equipe. Perfil, tema e "Sair da conta" ficam no rodapé (`ProfileSwitcher`).
- **Caixa de notificações:** `components/execucao/NotificationsDrawer.tsx`, sino na barra superior (`SciTecNavbar`). Abre um `Drawer` com a lista da própria pessoa (`GET /api/notifications`; `PATCH /api/notifications/[id]/read`), selo "Nova", botão "Marcar como lida" e link "Abrir projeto". Contagem atualizada ao montar e a cada 60 s; `aria-label` do sino traz o número de não lidas; estados com `LoadingState`, `EmptyState` e `ErrorState` ("Tentar de novo"). O aviso "Falha no envio do e-mail" só aparece se a API enviar `emailStatus = 'FALHOU'`; o DTO atual ainda não o envia (ver `docs/HANDOFF.md`).
- **Grupos:** Departamentos, Setores e Ferramentas (quando há ferramentas liberadas) são botões em linha inteira (ícone, texto, seta; `aria-expanded`) que só abrem/fecham, sem navegar. A unidade principal aparece marcada dentro de Departamentos; os setores ficam em seu próprio grupo. "Visão geral" (`/tools`) é o primeiro item de Ferramentas. Sem ferramentas liberadas, Ferramentas é um link simples para `/tools`. As abas internas das páginas de unidade não são repetidas na barra.
- **Sem estrutura fixa no componente:** `lib/navigation/build.ts` monta a árvore a partir do perfil, de `/api/units` (nomes e tipos) e de `lib/permissions.ts` (`canViewUnit`, `canUseNegociosTools`); só aparece o que a pessoa pode abrir. Rótulos, ícones por tipo/código de unidade, a rota de cada unidade, apelidos de rota e a lista de ferramentas estão em `lib/navigation/config.ts` (`NavConfig`). Outra EJ ajusta esse arquivo (ou, no futuro, fornece um `NavConfig` por organização), sem mexer no componente.
- **Fonte das unidades e falhas:** `/api/units` é a **única** fonte da lista (`components/navigation/useNavUnits.ts`). Não há unidades fixas, fallback nem identificação da organização por códigos; o perfil só filtra o que mostrar (`canViewUnit`), nunca cria unidades. Lista vazia com sucesso fica vazia, sem aviso. Falha (rede, status não-OK ou formato inválido) mostra, no fim da barra, o aviso "Não foi possível carregar as unidades" com "Tentar novamente", que refaz a consulta. `NavConfig` guarda só apresentação (rótulos, ícones por código e por tipo, rotas); unidades sem ícone próprio usam o ícone genérico do tipo.
- **Item ativo:** vence o prefixo de rota mais longo (`resolveActiveId`); o grupo que contém a página atual abre sozinho.
- **Limite conhecido:** a página `/setores/[dept]` ainda só conhece os quatro departamentos atuais; unidades de outras EJs aparecem na barra, mas a página própria depende de trabalho futuro.
## Área de análise (`/paineis`)
Três visões (Geral, Negócios, Projetos) com a mesma linguagem visual; o Diretório (departamentos, setores, membros) fica num link discreto da `PanelNav`.
- **Anatomia da visão:** `PageHeader` → `PeriodControls` (7/30/90, personalizado, "Comparar com o período anterior") → filtros e chips (`ActiveFilters`, "Limpar filtros") → `IndicatorGrid` → gráficos principais → lista do recorte (`DrillDownPanel`) → gráficos e detalhes secundários. Indicadores e gráficos principais ficam acima da dobra; a lista abre logo abaixo deles.
- **Indicador (`IndicatorGrid`):** cartão com faixa lateral de 4px e chip de ícone no tom semântico do assunto (`default` neutro, `danger` atrasos e perdas, `warning` vencimentos, `success` entregas e ganhos, `info` propostas), valor grande e o escopo escrito: **"Situação atual"** (ícone `Clock`) ou **"No período"** (ícone `CalendarRange`). A variação sobre o período anterior (ícone `TrendingUp`/`TrendingDown`/`Minus` e texto "Variação +3 (+50%)") só existe em indicador "No período" e só com a comparação ligada; é direção e valor, sem verde/vermelho (mais perdas ou mais atrasos não são "bons" nem "ruins" por si). Situação atual nunca mostra variação.
- **Semântica das séries comerciais:** propostas concluídas = `chart-5` (azul, padrão listras horizontais), ganhos comerciais = `success` (verde, padrão diagonal inversa), perdas = `danger` (padrão diagonal). `success` entrou como tom de série em `components/charts/chart-kit.tsx` (token `text-success`, padrão próprio): o gráfico nunca depende só da cor.
- **Ganho comercial não é faturamento:** `GanhoNote` (`components/paineis/shared.tsx`): faixa `bg-success-subtle`/`border-success/40` com ícone `Trophy`, rótulo "Ganho comercial", selo "Não é faturamento" (ícone `Info`) e a nota em texto. Aparece nas visões Negócios e no resumo comercial da Geral; a Geral só mostra o resumo, com link para Negócios, quando a API traz a chave `commercial`.
- **O roxo da marca** aparece só como estado: chip de filtro ativo (`bg-primary-subtle`), elemento de gráfico selecionado (`aria-pressed`), borda da lista aberta (`border-primary/40`), links e foco. Fundos e cartões seguem neutros.
- **Estado na URL:** período, comparação, filtros e a seleção de gráfico (`serie`, `bucket`, `fase` em Negócios; `ver` em Projetos). Recarregar ou compartilhar o link restaura o mesmo recorte. Abrir ou fechar uma lista usa `push` (o "Voltar" fecha); mudar filtro ou período usa `replace` e descarta a seleção. Abrir uma lista não recarrega os dados da página.
- **Lista do recorte:** `DrillDownPanel` (seção, não modal): título com o recorte, rótulo "Situação atual"/"No período", contagem igual à do gráfico, itens como links, "Fechar" e Esc; o foco vai para o título ao abrir e volta ao elemento clicado ao fechar. Projetos que a pessoa não pode ver em detalhe entram só na contagem, com a frase "N itens que você não tem permissão de detalhar".
- **Atualização:** ao mudar filtro ou período, os dados anteriores ficam na tela com "Atualizando" e opacidade reduzida (os controles não somem e o foco se mantém). Erro de uma seção: mensagem em `danger` e "Tentar de novo".
- **Largura:** nenhum gráfico força rolagem horizontal da página. Colunas simples (`ColumnChart`) cabem sem rolagem; colunas agrupadas de Negócios rolam dentro do próprio contêiner só quando há semanas demais (90 dias no celular); barras horizontais, pares e contadores empilham em telas estreitas.
- **Padrões de gráfico por métrica (Lote 4):**
  - Evolução no tempo de uma métrica (entregas): `ColumnChart`, eixo inteiro desde 0, valor acima de toda coluna positiva, total "N entregas no período" no cabeçalho.
  - Comparar séries por semana ou mês (propostas, ganhos, perdas): `GroupedColumns`, colunas agrupadas sólidas, totais no cabeçalho, mesma escala; abaixo de 640 px uma série por vez, com seletor.
  - Ranking ou partes de um todo (situação dos projetos, etapas do funil, origem e responsável dos leads, desfechos): `HorizontalBars`, nome completo (no celular, acima da barra), valor à direita, escala comum.
  - Duas medidas por categoria (no prazo × atrasadas por setor): `PairedBars`.
  - Poucas faixas de prazo: `CounterStrip`. Taxa: número com numerador e denominador ("20% · 3 de 15 cards"), sem rosca nem linha.
  - Todo gráfico tem `ChartFrame` com escopo ("Situação atual" ou "No período") e "Ver dados". Rosca, linha, barras empilhadas e linha do tempo não são usadas nas telas.
- **Limites conhecidos (Etapa 12):** o cartão "Próximos vencimentos" pode ter espaço vazio com poucos itens; o seletor de período aparece na tela de acesso negado; leitor de tela real não foi testado (tabela equivalente e lista de barras podem ser lidas em sequência). "Pular para o conteúdo" é o primeiro item do Tab em `/paineis` (vive no `AppShell`).
## Melhorias futuras
Kanban do Gente (`SectorTaskBoard`) ainda tem estilos próprios (já em tokens); botões ghost/danger escritos à mão sem variante equivalente; cores de fase e avatares já gravados no banco continuam com o valor original.
