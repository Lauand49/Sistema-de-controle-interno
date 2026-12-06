import type { EngineActor } from '@/lib/execucao/project-engine';

/** Monta a autoria de um evento comercial sem atribuir papel de gerência. */
export function buildCommercialEngineActor(actor: { id: string; name: string }): EngineActor {
  return {
    id: actor.id,
    name: actor.name,
    capacity: 'COMMERCIAL_EDITOR',
    delegatedById: null,
  };
}
