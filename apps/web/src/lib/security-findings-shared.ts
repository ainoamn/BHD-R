export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type FindingStatus = 'open' | 'in_progress' | 'fixed' | 'accepted' | 'false_positive';

export type SecurityFinding = {
  id: string;
  checkKey: string;
  titleAr: string;
  titleEn: string;
  severity: FindingSeverity;
  status: FindingStatus;
  category: string;
  detailAr: string;
  detailEn: string;
  evidence: string;
  notes: string;
  firstSeenAt: string;
  lastSeenAt: string;
  updatedAt: string;
};

export type SecurityFindingEvent = {
  id: string;
  findingId: string;
  createdAt: string;
  event: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string;
};

export type SecurityFindingsView = {
  ready: boolean;
  scannedAt: string | null;
  openCount: number;
  findings: SecurityFinding[];
  events: SecurityFindingEvent[];
};
