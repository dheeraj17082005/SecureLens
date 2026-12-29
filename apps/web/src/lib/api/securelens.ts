import type {
  AIInsightDTO,
  AIJobAcceptedDTO,
  AuthSessionDTO,
  CreateProjectInput,
  DashboardStatsDTO,
  FindingDTO,
  FindingStatus,
  FindingsQueryParams,
  HealthCheckPayload,
  LoginInput,
  PaginatedFindingsResult,
  PaginationMeta,
  ProjectDetailDTO,
  ProjectSummaryDTO,
  RegisterInput,
  ScanAcceptedDTO,
  ScanDTO,
} from '@/lib/types/api';
import { apiFetch, setCsrfToken } from './client';

export const MAX_RECOMMENDED_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB (matches backend default)

export async function getApiHealth(): Promise<HealthCheckPayload> {
  const res = await apiFetch<HealthCheckPayload>('/health');
  return res.data;
}

export async function getCurrentSession(): Promise<AuthSessionDTO> {
  const res = await apiFetch<AuthSessionDTO>('/auth/me');
  setCsrfToken(res.data.csrfToken);
  return res.data;
}

export async function registerAccount(input: RegisterInput): Promise<AuthSessionDTO> {
  const res = await apiFetch<AuthSessionDTO>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  setCsrfToken(res.data.csrfToken);
  return res.data;
}

export async function loginAccount(input: LoginInput): Promise<AuthSessionDTO> {
  const res = await apiFetch<AuthSessionDTO>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  setCsrfToken(res.data.csrfToken);
  return res.data;
}

export async function logoutAccount(): Promise<void> {
  try {
    await apiFetch<{ loggedOut: boolean }>('/auth/logout', { method: 'POST' });
  } finally {
    setCsrfToken(null);
  }
}

export async function getDashboardStats(): Promise<DashboardStatsDTO> {
  const res = await apiFetch<DashboardStatsDTO>('/dashboard/stats');
  return res.data;
}

export async function listProjects(): Promise<ProjectSummaryDTO[]> {
  const res = await apiFetch<ProjectSummaryDTO[]>('/projects');
  return Array.isArray(res.data) ? res.data : [];
}

export async function getProject(projectId: string): Promise<ProjectDetailDTO> {
  const res = await apiFetch<ProjectDetailDTO>(`/projects/${encodeURIComponent(projectId)}`);
  return res.data;
}

export async function createProject(input: CreateProjectInput): Promise<ProjectSummaryDTO> {
  const res = await apiFetch<ProjectSummaryDTO>('/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.data;
}

export async function uploadProjectScan(projectId: string, file: File): Promise<ScanAcceptedDTO> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await apiFetch<ScanAcceptedDTO>(`/projects/${encodeURIComponent(projectId)}/scans`, {
    method: 'POST',
    body: formData,
  });
  return res.data;
}

export async function getScan(scanId: string): Promise<ScanDTO> {
  const res = await apiFetch<ScanDTO>(`/scans/${encodeURIComponent(scanId)}`);
  return res.data;
}

export async function listScanFindings(
  scanId: string,
  params: FindingsQueryParams = {},
): Promise<PaginatedFindingsResult> {
  const search = new URLSearchParams();
  if (params.page) search.set('page', String(params.page));
  if (params.limit) search.set('limit', String(params.limit));
  if (params.severity) search.set('severity', params.severity);
  if (params.status) search.set('status', params.status);
  if (params.filePath?.trim()) search.set('filePath', params.filePath.trim());

  const qs = search.toString();
  const path = `/scans/${encodeURIComponent(scanId)}/findings${qs ? `?${qs}` : ''}`;
  const res = await apiFetch<FindingDTO[]>(path);

  const rawPagination = res.meta?.pagination as Partial<PaginationMeta> | undefined;
  const items = Array.isArray(res.data) ? res.data : [];
  const total = typeof rawPagination?.total === 'number' ? rawPagination.total : items.length;
  const limit =
    typeof rawPagination?.limit === 'number' ? rawPagination.limit : (params.limit ?? 20);
  const page = typeof rawPagination?.page === 'number' ? rawPagination.page : (params.page ?? 1);
  const totalPages =
    typeof rawPagination?.totalPages === 'number'
      ? rawPagination.totalPages
      : total === 0
        ? 0
        : Math.ceil(total / limit);

  return {
    items,
    pagination: { page, limit, total, totalPages },
  };
}

export async function updateFindingStatus(
  findingId: string,
  status: FindingStatus,
): Promise<FindingDTO> {
  const res = await apiFetch<FindingDTO>(`/findings/${encodeURIComponent(findingId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  return res.data;
}

export async function getFindingAI(findingId: string): Promise<AIInsightDTO> {
  const res = await apiFetch<AIInsightDTO>(`/findings/${encodeURIComponent(findingId)}/ai`);
  return res.data;
}

export async function requestFindingExplanation(findingId: string): Promise<AIJobAcceptedDTO> {
  const res = await apiFetch<AIJobAcceptedDTO>(
    `/findings/${encodeURIComponent(findingId)}/ai/explain`,
    { method: 'POST' },
  );
  return res.data;
}

export async function requestFindingFix(findingId: string): Promise<AIJobAcceptedDTO> {
  const res = await apiFetch<AIJobAcceptedDTO>(
    `/findings/${encodeURIComponent(findingId)}/ai/fix`,
    { method: 'POST' },
  );
  return res.data;
}
