import { describe, expect, it } from 'vitest';
import {
  cancelCardSchema,
  classifyStageSchema,
  hideMeetingSchema,
  meetingInputSchema,
  moveCardSchema,
  projectPlanSchema,
  reopenCardSchema,
  valueAdjustmentSchema,
} from '@/lib/commercial/validations';

describe('commercial request schemas', () => {
  it('accepts move requests and rejects user supplied actor identifiers', () => {
    expect(moveCardSchema.safeParse({ targetPhaseId: 'phase-1', dryRun: true, fieldValues: { notes: 'ok' } }).success).toBe(true);
    expect(moveCardSchema.safeParse({ targetPhaseId: 'phase-1', userId: 'spoofed' }).success).toBe(false);
    expect(moveCardSchema.safeParse({ targetPhaseId: ' ' }).success).toBe(false);
  });

  it('requires a valid meeting schedule or realization', () => {
    expect(meetingInputSchema.safeParse({ type: 'RD' }).success).toBe(false);
    expect(meetingInputSchema.safeParse({ type: 'RD', scheduled: { date: '2028-02-29', time: '09:30' } }).success).toBe(true);
    expect(meetingInputSchema.safeParse({ type: 'RP', held: { date: '2027-02-29', time: '09:30' } }).success).toBe(false);
    expect(meetingInputSchema.safeParse({ type: 'RD', held: { date: '2028-02-29', time: '24:00' } }).success).toBe(false);
  });

  it('requires justification for hiding, reopening, canceling and value adjustments', () => {
    for (const schema of [hideMeetingSchema, reopenCardSchema, cancelCardSchema]) {
      expect(schema.safeParse({ justification: '   ' }).success).toBe(false);
      expect(schema.safeParse({ justification: 'Correção aprovada' }).success).toBe(true);
    }
    expect(valueAdjustmentSchema.safeParse({ value: '0.00', justification: 'Motivo' }).success).toBe(false);
    expect(valueAdjustmentSchema.safeParse({ value: '125.50', justification: 'Motivo' }).success).toBe(true);
  });

  it('allows an incomplete plan draft but validates a confirmed plan', () => {
    expect(projectPlanSchema.safeParse({ units: [{ unitCode: 'DESIGN', order: 1 }] }).success).toBe(true);
    expect(projectPlanSchema.safeParse({ confirm: true, units: [{ unitCode: 'DESIGN', order: 1 }] }).success).toBe(false);
    expect(projectPlanSchema.safeParse({ confirm: true, units: [{ unitCode: 'DESIGN', order: 1, plannedSize: 2, dueDate: '2028-03-01' }] }).success).toBe(true);
    expect(projectPlanSchema.safeParse({ units: [{ unitCode: 'DESIGN', order: 1 }, { unitCode: 'DESIGN', order: 2 }] }).success).toBe(false);
  });

  it('accepts only configured stage types', () => {
    expect(classifyStageSchema.safeParse({ stageType: 'RD', confirmed: true }).success).toBe(true);
    expect(classifyStageSchema.safeParse({ stageType: 'RD' }).success).toBe(false);
    expect(classifyStageSchema.safeParse({ stageType: 'RD', confirmed: false }).success).toBe(false);
    expect(classifyStageSchema.safeParse({ stageType: 'inventado', confirmed: true }).success).toBe(false);
  });
});
