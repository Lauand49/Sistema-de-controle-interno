/**
 * Preferência de tema (claro, escuro ou do sistema). Puro e isomórfico.
 *
 * A preferência fica no `localStorage` do navegador (chave `scitec-theme`), por dispositivo: não há tabela nem
 * coluna nova. O script de `THEME_INIT_SCRIPT` roda no <head>, antes da primeira pintura, e aplica a classe
 * `dark` em <html>; assim a página não pisca no tema errado e o React não precisa decidir o tema na hidratação.
 */
export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'scitec-theme';
export const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' },
  { value: 'system', label: 'Usar configuração do sistema' },
];

/** Qualquer valor desconhecido (ou ausente) vira "system". */
export function parseThemePreference(raw: unknown): ThemePreference {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light';
  return preference;
}

/** Aplica o tema resolvido em <html>: classe `dark`/`light`, `color-scheme` e o atributo com a preferência. */
export function applyTheme(root: HTMLElement, preference: ThemePreference, resolved: ResolvedTheme): void {
  root.classList.toggle('dark', resolved === 'dark');
  root.classList.toggle('light', resolved === 'light');
  root.style.colorScheme = resolved;
  root.setAttribute('data-theme-preference', preference);
}

/** Script inline do <head>. Mantém a mesma lógica de `parseThemePreference` + `resolveTheme` (coberto por teste). */
export const THEME_INIT_SCRIPT = `(function(){try{var k='${THEME_STORAGE_KEY}';var p=localStorage.getItem(k);if(p!=='light'&&p!=='dark')p='system';var d=p==='dark'||(p==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.classList.toggle('light',!d);r.style.colorScheme=d?'dark':'light';r.setAttribute('data-theme-preference',p);}catch(e){}})();`;
