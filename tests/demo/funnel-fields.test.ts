/**
 * home-paineis-demo 3.3: o funil de demonstração precisa dos campos que a interface usa no fluxo comercial.
 * Sem `final_value` na etapa GANHO, a janela de Fechamento não oferece onde informar o valor final negociado e
 * nenhum Card da demonstração pode ser fechado pela interface (achado na verificação no navegador).
 */
import { describe, expect, it } from 'vitest';
import { DEMO_FUNNEL_FIELDS } from '../../scripts/demo/lib';
import { COMMERCIAL_CONFIG } from '@/lib/commercial/config';
import { SALES_TEMPLATE } from '@/lib/funnel-template';

describe('campos do funil de demonstração', () => {
  it('a etapa GANHO tem o campo de valor final usado pela janela de Fechamento, como no modelo do funil', () => {
    const final = DEMO_FUNNEL_FIELDS.find((f) => f.stage === 'GANHO' && f.name === COMMERCIAL_CONFIG.fields.finalValue);
    expect(final).toBeTruthy();
    const template = SALES_TEMPLATE.find((p) => p.stageType === 'GANHO')!.fields.find((f) => f.name === COMMERCIAL_CONFIG.fields.finalValue)!;
    expect(final!.type).toBe(template.type);
  });

  it('a etapa RD tem o campo de conclusão do diagnóstico e as chaves (ids derivados) não se repetem', () => {
    expect(DEMO_FUNNEL_FIELDS.some((f) => f.stage === 'RD' && f.name === 'diagnostic_conclusions')).toBe(true);
    const keys = DEMO_FUNNEL_FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
