'use client';

import { WorkTaskWorkflowDetail } from '@/components/work-task-workflow-detail';
import type { WorkTaskDetail } from '@/lib/work-task-shared';
import type { PortalRole } from '@/lib/types';

export function WorkTaskWorkspace({
  initial,
  locale,
  portal,
}: {
  initial: WorkTaskDetail;
  locale: 'ar' | 'en';
  portal: PortalRole;
}) {
  return <WorkTaskWorkflowDetail key={initial.id} id={initial.id} locale={locale} portal={portal} />;
}
