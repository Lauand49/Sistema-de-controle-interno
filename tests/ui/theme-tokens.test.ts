/** Tokens de cor: existem nos dois temas e atendem aos contrastes mínimos (WCAG 2.1 AA). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('app/globals.css', 'utf8');
const config = readFileSync('tailwind.config.js', 'utf8');
type Rgb = [number, number, number];

function block(selector: string): Record<string, Rgb> {
  const m = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css);
  expect(m, `bloco ${selector} em globals.css`).not.toBeNull();
  const out: Record<string, Rgb> = {};
  for (const [, k, r, g, b] of m![1].matchAll(/--([\w-]+):\s*(\d+) (\d+) (\d+);/g)) out[k] = [Number(r), Number(g), Number(b)];
  // Aliases (`--primary: var(--brand)`) resolvem para o valor do token apontado.
  for (const [, k, ref] of m![1].matchAll(/--([\w-]+):\s*var\(--([\w-]+)\);/g)) out[k] = out[ref];
  return out;
}
const lum = ([r, g, b]: Rgb) => {
  const f = (x: number) => ((x / 255) <= 0.03928 ? x / 255 / 12.92 : (((x / 255) + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function hsl([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [((h * 60) + 360) % 360, s, l];
}
const hueOf = (c: Rgb) => hsl(c)[0];

const THEMES = { claro: block(':root'), escuro: block('.dark') };
const SURFACES = ['surface', 'surface-raised', 'surface-sunken', 'surface-hover', 'surface-overlay', 'surface-input'];
const TONES = ['primary', 'success', 'warning', 'danger', 'info', 'dept-neg', 'dept-adm', 'dept-gente', 'dept-midias'];

describe('tokens de cor', () => {
  it('toda variável usada em tailwind.config.js existe nos dois temas', () => {
    const used = new Set([...config.matchAll(/v\('([\w-]+)'\)/g)].map((m) => m[1]));
    for (const tone of ['success', 'warning', 'danger', 'info', 'dept-neg', 'dept-adm', 'dept-gente', 'dept-midias']) {
      used.add(tone);
      used.add(`${tone}-soft`);
      used.add(`${tone}-subtle`);
    }
    used.delete('${name}');
    for (const [theme, vars] of Object.entries(THEMES)) {
      for (const name of used) {
        if (name.includes('$')) continue;
        expect(vars[name], `--${name} no tema ${theme}`).toBeDefined();
      }
    }
  });

  for (const [theme, t] of Object.entries(THEMES)) {
    describe(`contraste no tema ${theme}`, () => {
      it('texto principal e secundário (4,5:1) em todas as superfícies; desabilitado (3:1)', () => {
        for (const s of SURFACES) {
          expect(contrast(t.fg, t[s]), `fg sobre ${s}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t['fg-muted'], t[s]), `fg-muted sobre ${s}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t['fg-subtle'], t[s]), `fg-subtle sobre ${s}`).toBeGreaterThanOrEqual(3);
        }
      });
      it('texto branco sobre as cores sólidas (botões, selos)', () => {
        for (const solid of [...TONES, 'primary-hover']) {
          expect(contrast(t['primary-foreground'], t[solid]), `branco sobre ${solid}`).toBeGreaterThanOrEqual(4.5);
        }
      });
      it('texto "soft" de cada tom sobre o seu fundo "subtle" e sobre as superfícies', () => {
        for (const tone of TONES) {
          for (const bg of [`${tone}-subtle`, 'surface', 'surface-raised', 'surface-overlay']) {
            expect(contrast(t[`${tone}-soft`], t[bg]), `${tone}-soft sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });
      it('borda de campo tem 3:1 sobre o fundo do campo; anel de foco 3:1 sobre as superfícies', () => {
        expect(contrast(t['border-control'], t['surface-input'])).toBeGreaterThanOrEqual(3);
        for (const s of ['surface', 'surface-raised', 'surface-overlay']) {
          expect(contrast(t.focus, t[s]), `foco sobre ${s}`).toBeGreaterThanOrEqual(3);
        }
      });
    });
  }

  it('o roxo da marca é a cor primária nos dois temas (matiz violeta, sem teal/verde nem neon)', () => {
    for (const [theme, t] of Object.entries(THEMES)) {
      for (const k of ['', '-hover', '-soft', '-subtle']) {
        expect(t[`primary${k}`], `primary${k} (${theme}) aponta para brand${k}`).toEqual(t[`brand${k}`]);
      }
      // matiz entre 250° e 290° (violeta/roxo)
      const hue = hueOf(t.brand);
      expect(hue, `matiz do roxo no tema ${theme}`).toBeGreaterThanOrEqual(250);
      expect(hue).toBeLessThanOrEqual(290);
      // "sem neon": saturação HSL contida e o roxo de marca não passa de 60% de luminosidade
      const [, sat, light] = hsl(t.brand);
      expect(sat, 'saturação').toBeLessThanOrEqual(0.8);
      expect(light, 'luminosidade').toBeLessThanOrEqual(0.6);
      expect(hueOf(t['brand-soft'])).toBeGreaterThanOrEqual(250);
      expect(hueOf(t['brand-soft'])).toBeLessThanOrEqual(290);
    }
  });

  it('a cor primária não é a de nenhum departamento', () => {
    for (const t of Object.values(THEMES)) {
      for (const dept of ['dept-neg', 'dept-adm', 'dept-gente', 'dept-midias']) {
        expect(t[dept]).not.toEqual(t.primary);
      }
    }
  });

  it('globals.css respeita movimento reduzido e define barras de rolagem e controles nativos', () => {
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('::-webkit-scrollbar');
    expect(css).toContain('::file-selector-button');
    expect(css).toContain('accent-color');
  });
});
