export type {
  AICodeChangeDTO,
  AIInsightDTO,
  AIInsightGenerationStatus,
  AIJobAcceptedDTO,
  ApiErrorDetail,
  ApiErrorResponse,
  ApiResponse,
  ApiSuccessResponse,
  AuthSessionDTO,
  FindingDTO,
  FindingSeverity,
  FindingStatus,
  HealthCheckPayload,
  LoginInput,
  PaginationMeta,
  RegisterInput,
  ScanAcceptedDTO,
  ScanDTO,
  ScanStatus,
  UserDTO,
} from '@securelens/shared';

import type {
  FindingDTO,
  FindingSeverity,
  FindingStatus,
  PaginationMeta,
  ScanDTO,
  ScanStatus,
} from '@securelens/shared';

/**
 * Frontend contract types for endpoints requested in the SecureLens API spec.
 * NOTE: As of Phase 4, the backend currently implements:
 *   - GET  /api/health
 *   - POST /api/projects/:id/scans
 *   - GET  /api/scans/:id
 *   - GET  /api/scans/:id/findings
 *   - POST /api/findings/:id/ai/explain
 *   - POST /api/findings/:id/ai/fix
 *   - GET  /api/findings/:id/ai
 * The Project CRUD, Finding PATCH, and Dashboard Stats types below match the
 * requested API contracts and render honest unavailable states until implemented.
 */
export interface ProjectSummaryDTO {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt?: string;
  scanCount?: number;
  vulnerabilityCount?: number;
  latestScanStatus?: ScanStatus | null;
  latestScanId?: string | null;
  latestScanAt?: string | null;
}

export interface ProjectDetailDTO extends ProjectSummaryDTO {
  scans?: ScanDTO[];
}

export interface CreateProjectInput {
  name: string;
  description?: string;
}

export interface SeverityBreakdown {
  ERROR: number;
  WARNING: number;
  INFO: number;
}

export interface RecentScanItemDTO {
  id: string;
  projectId: string;
  projectName?: string;
  status: ScanStatus;
  totalFindings?: number;
  createdAt: string;
  completedAt?: string | null;
}

export interface DashboardStatsDTO {
  totalProjects: number;
  totalScans: number;
  completedScans: number;
  failedScans: number;
  totalVulnerabilities: number;
  severityBreakdown?: Partial<SeverityBreakdown>;
  recentScans?: RecentScanItemDTO[];
  recentProjects?: ProjectSummaryDTO[];
}

export interface FindingsQueryParams {
  page?: number;
  limit?: number;
  severity?: FindingSeverity;
  status?: FindingStatus;
  filePath?: string;
}

export interface PaginatedFindingsResult {
  items: FindingDTO[];
  pagination: PaginationMeta;
}
