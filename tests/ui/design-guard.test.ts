/**
 * Guarda de consistência visual (Etapa 6). Falha se aparecer:
 *  - emoji usado como ícone em app/ ou components/ (use lucide-react);
 *  - cores fora dos tokens semânticos (paleta crua, branco/preto, hex), gradientes e efeitos do visual antigo.
 * Exceções (documentadas em docs/DESIGN.md): texto GERADO/salvo pelo sistema que contém emoji como conteúdo.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{23E9}-\u{23FF}\u{2B50}\u{2B06}\u{2705}\u{274C}\u{2714}\u{2728}\u{2794}]/u;

/** arquivo -> motivo. Só pode ter emoji em texto que vira dado (proposta copiada, descrição salva). */
const EMOJI_EXCEPTIONS: Record<string, string> = {
  'app/tools/pricing/page.tsx': 'texto da proposta comercial copiado para a área de transferência',
  'components/modals/CreateRequestModal.tsx': 'descrição da solicitação gravada no banco (formato salvo não muda)',
  'components/modals/ClosedDealContractModal.tsx': 'descrição da solicitação gravada no banco (formato salvo não muda)',
};
/**
 * Cores: as telas só usam os tokens semânticos do tailwind.config.js (bg-surface-raised, text-fg-muted,
 * bg-primary, text-danger-soft, bg-dept-neg-subtle...). Paleta crua do Tailwind, branco/preto e hex em classe
 * quebram o tema claro/escuro e trazem de volta o visual antigo (roxo neon). Sem exceções.
 */
const PALETTE =
  /(?<![\w-])(?:[\w[\]&>*-]+:)*(?:bg|text|border(?:-[trblxy])?|ring(?:-offset)?|divide|from|via|to|placeholder|fill|stroke|shadow|outline|decoration|accent|caret)-(?:slate|gray|zinc|neutral|stone|purple|indigo|violet|fuchsia|pink|blue|sky|cyan|teal|emerald|green|lime|yellow|amber|orange|red|rose)-\d{2,3}(?![\w-])/;
const WHITE_BLACK = /(?<![\w-])(?:[\w[\]&>*-]+:)*(?:bg|text|border|ring|divide|from|via|to|fill|stroke|shadow)-(?:white|black)(?![\w-])/;
const HEX_IN_CLASS = /class(?:Name)?=.*#[0-9a-fA-F]{3,8}\b/;
/** Efeitos do visual antigo: brilho/vidro e sombras fortes. */
const OLD_EFFECTS = /(?<![\w-])(?:shadow-glow|scitec-glow|scitec-glass|shadow-2xl|shadow-xl|backdrop-blur-(?:md|lg|xl|2xl|3xl))(?![\w-])/;
/**
 * `bg-gradient-to-` só onde o degradê é função, não enfeite. Exceções por arquivo.
 */
const GRADIENT_EXCEPTIONS: Record<string, string> = {
  'components/kanban/KanbanColumn.tsx': 'degradê que indica mais cards na faixa horizontal',
};
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.tsx')) out.push(p);
  }
  return out;
}
const files = [...walk('app'), ...walk('components')];
const code = (p: string) =>
  readFileSync(p, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('{/*') && !l.trim().startsWith('*'));

/** Fim da tag JSX que começa em `i`, respeitando {...} e aspas. */
function tagEnd(src: string, i: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return j;
  }
  return src.length;
}

/**
 * Controles crus permitidos: tipos que não têm componente em components/ui (caixa de seleção, opção, arquivo,
 * faixa, cor, oculto). Textos, datas, números, <select> e <textarea> devem usar Input/Select/Textarea/DateInput.
 */
const RAW_INPUT_TYPES = ['checkbox', 'radio', 'file', 'range', 'color', 'hidden'];
/** arquivo -> motivo, para controles crus de outros tipos. Vazio de propósito. */
const RAW_CONTROL_EXCEPTIONS: Record<string, string> = {};

function rawControls(p: string): string[] {
  const src = readFileSync(p, 'utf8');
  const found: string[] = [];
  for (const m of src.matchAll(/<(input|select|textarea)\b/g)) {
    const tag = src.slice(m.index!, tagEnd(src, m.index! + m[0].length) + 1);
    const type = /type=["']([a-z-]+)["']/.exec(tag)?.[1];
    if (m[1] === 'input' && type && RAW_INPUT_TYPES.includes(type)) continue;
    found.push(`${p}: ${tag.replace(/\s+/g, ' ').slice(0, 70)}`);
  }
  return found;
}

describe('guarda de design', () => {
  it('nenhum <input>/<select>/<textarea> cru fora de components/ui (use Input, Select, Textarea, DateInput)', () => {
    const found = files.filter((p) => !p.startsWith('components/ui/') && !(p in RAW_CONTROL_EXCEPTIONS)).flatMap(rawControls);
    expect(found).toEqual([]);
  });

  it('nenhum emoji como ícone (exceções documentadas)', () => {
    const found = files
      .filter((p) => !(p in EMOJI_EXCEPTIONS))
      .flatMap((p) => code(p).map((l, i) => ({ p, i, l })).filter(({ l }) => EMOJI.test(l)).map(({ p, l }) => `${p}: ${l.trim().slice(0, 80)}`));
    expect(found).toEqual([]);
  });

  it('nenhuma cor da paleta do Tailwind, branco/preto ou hex em classe (use os tokens semânticos)', () => {
    const found = files.flatMap((p) =>
      code(p)
        .filter((l) => PALETTE.test(l) || WHITE_BLACK.test(l) || HEX_IN_CLASS.test(l))
        .map((l) => `${p}: ${l.trim().slice(0, 100)}`),
    );
    expect(found).toEqual([]);
  });
  it('sem os efeitos do visual antigo (brilho, vidro, sombras fortes)', () => {
    const found = files.flatMap((p) => code(p).filter((l) => OLD_EFFECTS.test(l)).map((l) => `${p}: ${l.trim().slice(0, 90)}`));
    expect(found).toEqual([]);
  });
  it('nenhum gradiente fora das exceções documentadas', () => {
    const found = files
      .filter((p) => !(p in GRADIENT_EXCEPTIONS))
      .flatMap((p) => code(p).filter((l) => l.includes('bg-gradient-to-')).map((l) => `${p}: ${l.trim().slice(0, 90)}`));
    expect(found).toEqual([]);
  });
  it('as exceções existem e têm motivo', () => {
    for (const [p, why] of Object.entries({ ...EMOJI_EXCEPTIONS, ...GRADIENT_EXCEPTIONS })) {
      expect(statSync(p).isFile()).toBe(true);
      expect(why.length).toBeGreaterThan(10);
    }
  });

  it('o roxo é a identidade: --primary* aponta para --brand* (a matiz violeta é conferida em theme-tokens.test.ts)', () => {
    const css = readFileSync('app/globals.css', 'utf8');
    for (const k of ['', '-hover', '-soft', '-subtle', '-foreground']) {
      expect(css).toContain(`--primary${k}: var(--brand${k});`);
    }
  });
  it('o tema é decidido pela preferência (script no <head>), não fixo no <html>', () => {
    const layout = readFileSync('app/layout.tsx', 'utf8');
    expect(layout).toContain('THEME_INIT_SCRIPT');
    expect(layout).toContain('suppressHydrationWarning');
    expect(layout).not.toMatch(/<html[^>]*className="[^"]*\bdark\b/);
    expect(readFileSync('tailwind.config.js', 'utf8')).toContain("darkMode: 'class'");
  });
});
