import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createProject: vi.fn(),
  listProjectsWithStats: vi.fn(),
  findProjectWithScansById: vi.fn(),
  findFindingById: vi.fn(),
  updateFindingStatus: vi.fn(),
  getDashboardStats: vi.fn(),
}));

vi.mock('../src/repositories/project.repository', () => ({
  createProject: mocks.createProject,
  listProjectsWithStats: mocks.listProjectsWithStats,
  findProjectWithScansById: mocks.findProjectWithScansById,
  findProjectById: vi.fn(),
}));

vi.mock('../src/repositories/finding.repository', () => ({
  findFindingById: mocks.findFindingById,
  updateFindingStatus: mocks.updateFindingStatus,
  findFindingsByScan: vi.fn(),
  persistScanFindings: vi.fn(),
}));

vi.mock('../src/repositories/dashboard.repository', () => ({
  getDashboardStats: mocks.getDashboardStats,
}));

import { createApp } from '../src/app';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const SCAN_ID = '22222222-2222-4222-8222-222222222222';
const FINDING_ID = '33333333-3333-4333-8333-333333333333';
const AUTH_COOKIE = 'securelens_session=test-valid-session-token-123456';
const TEST_CSRF = 'test-csrf-token-value';

vi.mock('../src/services/auth.service', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    resolveActiveSession: vi.fn(async (token: string) => {
      if (token !== 'test-valid-session-token-123456') return null;
      return {
        user: {
          id: USER_ID,
          name: 'Test User',
          email: 'test@example.com',
          createdAt: new Date().toISOString(),
        },
        tokenHash: 'test-token-hash',
        csrfToken: TEST_CSRF,
      };
    }),
  };
});

describe('Projects, Finding Status & Dashboard API', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('POST /api/projects creates a project and returns 201', async () => {
    const now = new Date();
    mocks.createProject.mockResolvedValue({
      id: PROJECT_ID,
      name: 'payments-api',
      description: 'Checkout service',
      createdAt: now,
      updatedAt: now,
    });

    const res = await request(app)
      .post('/api/projects')
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .send({ name: 'payments-api', description: 'Checkout service' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      id: PROJECT_ID,
      name: 'payments-api',
      scanCount: 0,
      vulnerabilityCount: 0,
    });
  });

  it('POST /api/projects rejects missing/empty name with 422', async () => {
    const res = await request(app)
      .post('/api/projects')
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .send({ name: '   ' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/projects returns project list with computed stats', async () => {
    const now = new Date();
    mocks.listProjectsWithStats.mockResolvedValue([
      {
        id: PROJECT_ID,
        name: 'payments-api',
        description: null,
        createdAt: now,
        updatedAt: now,
        scans: [
          { id: SCAN_ID, status: 'COMPLETED', totalFindings: 3, createdAt: now, completedAt: now },
        ],
        _count: { scans: 1 },
      },
    ]);

    const res = await request(app).get('/api/projects').set('Cookie', AUTH_COOKIE);
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      id: PROJECT_ID,
      scanCount: 1,
      vulnerabilityCount: 3,
      latestScanStatus: 'COMPLETED',
    });
  });

  it('GET /api/projects/:id validates UUID and returns 404 for unknown project', async () => {
    const bad = await request(app).get('/api/projects/not-a-uuid').set('Cookie', AUTH_COOKIE);
    expect(bad.status).toBe(422);

    mocks.findProjectWithScansById.mockResolvedValue(null);
    const missing = await request(app)
      .get(`/api/projects/${PROJECT_ID}`)
      .set('Cookie', AUTH_COOKIE);
    expect(missing.status).toBe(404);
  });

  it('PATCH /api/findings/:id updates finding status and rejects invalid status', async () => {
    const bad = await request(app)
      .patch(`/api/findings/${FINDING_ID}`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .send({ status: 'CLOSED' });
    expect(bad.status).toBe(422);

    const now = new Date();
    mocks.findFindingById.mockResolvedValue({ id: FINDING_ID });
    mocks.updateFindingStatus.mockResolvedValue({
      id: FINDING_ID,
      scanId: SCAN_ID,
      ruleId: 'test.rule',
      title: 'Test',
      severity: 'ERROR',
      filePath: 'src/app.js',
      lineNumber: 1,
      endLine: 1,
      column: 1,
      endColumn: 5,
      description: 'desc',
      codeSnippet: null,
      cwe: [],
      owasp: [],
      confidence: null,
      metadata: null,
      status: 'RESOLVED',
      createdAt: now,
      updatedAt: now,
    });

    const ok = await request(app)
      .patch(`/api/findings/${FINDING_ID}`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .send({ status: 'RESOLVED' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('RESOLVED');
  });

  it('GET /api/dashboard/stats returns aggregated metrics', async () => {
    mocks.getDashboardStats.mockResolvedValue({
      totalProjects: 2,
      totalScans: 4,
      completedScans: 3,
      failedScans: 1,
      totalVulnerabilities: 5,
      severityBreakdown: { ERROR: 2, WARNING: 2, INFO: 1 },
      recentScans: [],
      recentProjects: [],
    });

    const res = await request(app).get('/api/dashboard/stats').set('Cookie', AUTH_COOKIE);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      totalProjects: 2,
      completedScans: 3,
      failedScans: 1,
      totalVulnerabilities: 5,
    });
  });
});
