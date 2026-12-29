/**
 * @securelens/shared
 *
 * Shared TypeScript contracts, enums, and DTO types consumed by both
 * @securelens/api and @securelens/web.
 */

export const SHARED_PACKAGE_VERSION = '0.1.0';

export const SCAN_STATUSES = ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED'] as const;
export type ScanStatus = (typeof SCAN_STATUSES)[number];

export const FINDING_SEVERITIES = ['ERROR', 'WARNING', 'INFO'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export const FINDING_STATUSES = ['OPEN', 'RESOLVED', 'IGNORED'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export const AI_INSIGHT_GENERATION_STATUSES = [
  'NOT_GENERATED',
  'PENDING',
  'GENERATING',
  'COMPLETED',
  'FAILED',
] as const;
export type AIInsightGenerationStatus = (typeof AI_INSIGHT_GENERATION_STATUSES)[number];

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorDetail;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface HealthCheckPayload {
  status: 'ok';
  service: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  database?: 'connected' | 'disconnected' | 'unconfigured';
}

export interface ScanAcceptedDTO {
  scanId: string;
  projectId: string;
  status: ScanStatus;
  createdAt: string;
}

export interface ScanDTO {
  id: string;
  projectId: string;
  status: ScanStatus;
  totalFindings: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  errorMessage: string | null;
}

export interface FindingDTO {
  id: string;
  scanId: string;
  ruleId: string;
  title: string;
  severity: FindingSeverity;
  filePath: string;
  lineNumber: number;
  endLine: number | null;
  column: number | null;
  endColumn: number | null;
  description: string;
  codeSnippet: string | null;
  cwe: string[];
  owasp: string[];
  confidence: string | null;
  metadata: Record<string, unknown> | null;
  status: FindingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AICodeChangeDTO {
  before: string;
  after: string;
}

export interface AIInsightDTO {
  findingId: string;
  aiAvailable: boolean;
  generationStatus: AIInsightGenerationStatus;
  explanationStatus: AIInsightGenerationStatus;
  fixStatus: AIInsightGenerationStatus;
  explanation: string | null;
  contextAnalysis: string | null;
  attackScenario: string | null;
  impact: string | null;
  recommendation: string | null;
  fixedCode: string | null;
  fixRationale: string | null;
  changes: AICodeChangeDTO[] | null;
  additionalNotes: string | null;
  provider: string | null;
  model: string | null;
  promptVersion: string | null;
  sourceContextAvailable: boolean | null;
  secretsRedactedCount: number;
  explanationGeneratedAt: string | null;
  fixGeneratedAt: string | null;
  explanationErrorCode: string | null;
  explanationErrorMessage: string | null;
  fixErrorCode: string | null;
  fixErrorMessage: string | null;
  updatedAt: string | null;
}

export interface AIJobAcceptedDTO {
  findingId: string;
  kind: 'explanation' | 'fix';
  status: AIInsightGenerationStatus;
  cached: boolean;
  jobId?: string;
}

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

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface AuthSessionDTO {
  user: UserDTO;
  csrfToken: string;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}
