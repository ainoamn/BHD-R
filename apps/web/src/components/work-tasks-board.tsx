'use client';

import { WorkTaskWorkflowBoard } from '@/components/work-task-workflow-board';
import type { PortalRole } from '@/lib/types';

export function WorkTasksBoard(props: {
  portal: PortalRole;
  locale: 'ar' | 'en';
  active: boolean;
}) {
  return <WorkTaskWorkflowBoard {...props} />;
}
