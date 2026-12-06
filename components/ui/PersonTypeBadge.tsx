import React from 'react';
import { Briefcase, Crown, Layers, Star, Users } from 'lucide-react';
import { PERSON_TYPE_LABEL, type PersonType } from '@/lib/permissions';

const STYLES: Record<PersonType, { className: string; Icon: typeof Crown }> = {
  PRESIDENTE: { className: 'bg-warning-subtle text-warning-soft border-warning/40', Icon: Crown },
  VICE_PRESIDENTE: { className: 'bg-warning-subtle text-warning-soft border-warning/40', Icon: Star },
  GERENTE_DEPARTAMENTO: { className: 'bg-info-subtle text-info-soft border-info/40', Icon: Briefcase },
  GERENTE_SETOR: { className: 'bg-primary-subtle text-primary-soft border-primary/40', Icon: Users },
  ASSESSOR: { className: 'bg-success-subtle text-success-soft border-success/40', Icon: Layers },
};

/** Selo com o tipo mais alto da pessoa (Presidente, Vice, Gerente de Depto/Setor, Assessor). */
export const PersonTypeBadge: React.FC<{ type: PersonType; className?: string }> = ({ type, className = '' }) => {
  const { className: style, Icon } = STYLES[type] ?? STYLES.ASSESSOR;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full border ${style} ${className}`}
    >
      <Icon className="w-3 h-3" aria-hidden="true" /> {PERSON_TYPE_LABEL[type]}
    </span>
  );
};
