'use client';

import React from 'react';
import { CardActivity } from '@/types';
import { Clock, ArrowRight, PlusCircle, Edit3, User as UserIcon } from 'lucide-react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface ActivityTimelineProps {
  activities: CardActivity[];
}

export const ActivityTimeline: React.FC<ActivityTimelineProps> = ({ activities }) => {
  if (!activities || activities.length === 0) {
    return (
      <div className="text-center py-6 text-fg-muted text-sm">
        Nenhuma atividade registrada ainda.
      </div>
    );
  }

  const getActivityIcon = (type: string) => {
    switch (type) {
      case 'PHASE_CHANGE':
        return <ArrowRight className="w-4 h-4 text-primary-soft" />;
      case 'CARD_CREATED':
        return <PlusCircle className="w-4 h-4 text-success-soft" />;
      case 'FIELD_UPDATED':
        return <Edit3 className="w-4 h-4 text-info-soft" />;
      default:
        return <Clock className="w-4 h-4 text-fg-subtle" />;
    }
  };

  const formatDate = (dateStr: string) => {
    try {
      const date = parseISO(dateStr);
      return formatDistanceToNow(date, { addSuffix: true, locale: ptBR });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="flow-root">
      <ul className="-mb-8">
        {activities.map((activity, idx) => {
          let metadataObj: any = null;
          if (activity.metadata) {
            try {
              metadataObj = JSON.parse(activity.metadata);
            } catch {
              metadataObj = null;
            }
          }

          return (
            <li key={activity.id}>
              <div className="relative pb-8">
                {idx !== activities.length - 1 ? (
                  <span
                    className="absolute top-4 left-4 -ml-px h-full w-0.5 bg-border"
                    aria-hidden="true"
                  />
                ) : null}

                <div className="relative flex space-x-3 items-start">
                  <div>
                    <span className="h-8 w-8 rounded-full bg-surface-hover border border-border-strong flex items-center justify-center ring-4 ring-surface-raised">
                      {getActivityIcon(activity.type)}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {activity.user ? (
                          <span className="text-xs font-semibold text-fg flex items-center gap-1">
                            {activity.user.avatar ? (
                              <img
                                src={activity.user.avatar}
                                alt={activity.user.name}
                                className="w-4 h-4 rounded-full"
                              />
                            ) : (
                              <UserIcon className="w-3.5 h-3.5" />
                            )}
                            {activity.user.name}
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-fg-muted">Sistema</span>
                        )}
                      </div>
                      <span className="text-xs text-fg-muted">
                        {formatDate(activity.createdAt)}
                      </span>
                    </div>

                    <p className="text-sm text-fg mt-1">
                      {activity.description}
                    </p>

                    {metadataObj && metadataObj.fromPhase && metadataObj.toPhase && (
                      <div className="mt-1.5 flex items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 rounded bg-surface-sunken text-fg-muted font-medium">
                          {metadataObj.fromPhase}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-fg-muted" />
                        <span className="px-2 py-0.5 rounded bg-primary-subtle text-primary-soft font-semibold">
                          {metadataObj.toPhase}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
