import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
      // Módulos com `import 'server-only'` (ex.: lib/org/load.ts, usado por lib/users.ts) precisam
      // ser importáveis nos testes; testes que já usam vi.mock('server-only') continuam valendo.
      'server-only': path.resolve(__dirname, 'tests/setup/server-only-stub.ts'),
    },
  },
  // O tsconfig do Next usa `jsx: preserve`; nos testes de componentes o JSX é transformado aqui.
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    // Padrão `node`; testes de componentes declaram `// @vitest-environment jsdom` no arquivo.
    environment: 'node',
    // Os testes de integração compartilham UM banco (scitec_test) e mexem em tabelas globais (Unit, OrgRole, gerências):
    // em paralelo entre arquivos dão deadlock e interferência. Com RUN_DB_TESTS=1 os arquivos rodam em sequência.
    fileParallelism: process.env.RUN_DB_TESTS !== '1',
    // Apenas arquivos *.test.ts(x): os scripts antigos (tests/lead-tools-test.ts,
    // tests/phase-gate-test.ts) ficam de fora.
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    // next-auth importa "next/server" sem extensão; o Node ESM puro não resolve. Inline deixa o Vite resolver
    // (necessário para exercitar o middleware real em tests/auth).
    server: { deps: { inline: ['next-auth'] } },
    setupFiles: ['tests/setup/no-network.ts', 'tests/setup/integration-env.ts'],
  },
});
