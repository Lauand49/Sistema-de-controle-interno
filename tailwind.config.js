/** @type {import('tailwindcss').Config} */
// Tokens semânticos com DOIS temas (claro e escuro). Cada cor aponta para uma variável CSS de `app/globals.css`
// (`:root` = claro, `.dark` = escuro), então `bg-surface-raised` muda sozinho com o tema e aceita opacidade
// (`bg-surface-raised/60`). Não use cores da paleta do Tailwind (slate, purple...) nas telas: a guarda
// `tests/ui/design-guard.test.ts` falha. Ver docs/DESIGN.md.
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const tone = (name) => ({ DEFAULT: v(name), soft: v(`${name}-soft`), subtle: v(`${name}-subtle`) });

module.exports = {
  // A classe `dark` é aplicada no <html> pelo script de tema (app/layout.tsx) conforme a preferência salva.
  darkMode: 'class',
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // Superfícies (do fundo da página ao que flutua sobre ela).
        surface: {
          DEFAULT: v('surface'), // fundo da página
          sunken: v('surface-sunken'), // campos, trilhos e áreas rebaixadas
          raised: v('surface-raised'), // cards, tabelas, painéis
          overlay: v('surface-overlay'), // modais, menus, popovers
          hover: v('surface-hover'), // hover e item selecionado neutro
          input: v('surface-input'), // fundo dos campos de formulário
        },
        border: { DEFAULT: v('border'), strong: v('border-strong'), control: v('border-control') },
        fg: { DEFAULT: v('fg'), muted: v('fg-muted'), subtle: v('fg-subtle') },
        // Ação primária, foco, seleção, links e estados ativos: o ROXO DA MARCA SciTec jr. (refinado). Não é cor de departamento.
        primary: {
          DEFAULT: v('primary'),
          hover: v('primary-hover'),
          soft: v('primary-soft'), // texto/ícone de destaque sobre as superfícies
          subtle: v('primary-subtle'), // fundo de item selecionado/destacado
          foreground: v('primary-foreground'),
        },
        // Estados semânticos: DEFAULT = preenchimento sólido (texto branco), soft = texto/ícone, subtle = fundo.
        success: tone('success'),
        warning: tone('warning'),
        danger: tone('danger'),
        info: tone('info'),
        // Identidade dos departamentos (nunca para ação primária).
        dept: {
          neg: tone('dept-neg'),
          adm: tone('dept-adm'),
          gente: tone('dept-gente'),
          midias: tone('dept-midias'),
        },
        // Séries de gráficos e dados (categóricas, legíveis nos dois temas).
        chart: { 1: v('chart-1'), 2: v('chart-2'), 3: v('chart-3'), 4: v('chart-4'), 5: v('chart-5'), 6: v('chart-6') },
        // Alias explícito do roxo de marca (mesmos valores de `primary`).
        brand: { DEFAULT: v('brand'), hover: v('brand-hover'), soft: v('brand-soft'), subtle: v('brand-subtle') },
        scrim: v('scrim'), // fundo atrás de modais
        muted: v('fg-muted'),
      },
      borderRadius: {
        card: '0.75rem',
        control: '0.5rem',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        overlay: 'var(--shadow-overlay)',
      },
      ringColor: { focus: v('focus') },
    },
  },
  plugins: [],
};
