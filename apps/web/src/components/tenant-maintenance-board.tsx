'use client';

import { useState, type ComponentProps } from 'react';
import dynamic from 'next/dynamic';
import { OperationsWorkspaceClient } from '@/components/operations-workspace-client';

const MaintenanceWorkflowBoard = dynamic(
  () => import('./maintenance-workflow-board').then((module) => module.MaintenanceWorkflowBoard),
  { ssr: false },
);

export function OwnerMaintenanceWorkspace({
  locale,
  active,
  initialPayload,
}: {
  locale: 'ar' | 'en';
  active: boolean;
  initialPayload: ComponentProps<typeof OperationsWorkspaceClient>['initialPayload'];
}) {
  const [legacy, setLegacy] = useState(false);
  if (legacy) {
    return (
      <>
        <div style={{ marginBottom: '0.5rem' }}>
          <button type="button" className="button button--quiet" onClick={() => setLegacy(false)}>
            {locale === 'ar' ? 'العودة إلى إدارة الصيانة' : 'Back to maintenance management'}
          </button>
        </div>
        <OperationsWorkspaceClient
          portal="owner"
          section="maintenance"
          locale={locale}
          active={active}
          initialPayload={initialPayload ?? null}
        />
      </>
    );
  }
  return (
    <MaintenanceWorkflowBoard locale={locale} active={active} onLegacy={() => setLegacy(true)} />
  );
}
