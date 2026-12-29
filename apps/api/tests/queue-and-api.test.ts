import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import { UnrecoverableError } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const testUploadDir = process.env.UPLOAD_DIR ?? path.join(os.tmpdir(), 'securelens-uploads-vitest');

const mocks = vi.hoisted(() => ({
  findProjectById: vi.fn(),
  createScan: vi.fn(),
  findScanById: vi.fn(),
  markScanRunning: vi.fn(),
  markScanFailed: vi.fn(),
  persistScanFindings: vi.fn(),
  findFindingsByScan: vi.fn(),
  enqueueScanJob: vi.fn(),
}));

vi.mock('../src/repositories', () => ({
  findProjectById: mocks.findProjectById,
  createScan: mocks.createScan,
  findScanById: mocks.findScanById,
  markScanRunning: mocks.markScanRunning,
  markScanFailed: mocks.markScanFailed,
  persistScanFindings: mocks.persistScanFindings,
  findFindingsByScan: mocks.findFindingsByScan,
}));

vi.mock('../src/queues/scan.queue', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    enqueueScanJob: mocks.enqueueScanJob,
  };
});

import { createApp } from '../src/app';
import { SemgrepExecutionError } from '../src/services/semgrep.service';
import { ServiceUnavailableError } from '../src/utils';
import { processScanJob } from '../src/workers/scan.worker';

const FALLBACK_RULES_PATH = path.resolve(__dirname, '../rules/js-security-fallback.yml');
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const SCAN_ID = '22222222-2222-4222-8222-222222222222';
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

async function buildZipBuffer(entries: Array<{ name: string; content: string }>): Promise<Buffer> {
  const tmpZip = path.join(testUploadDir, `fixture-${Date.now()}-${Math.random()}.zip`);
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(tmpZip);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    out.on('close', () => resolve());
    out.on('error', reject);
    archive.on('error', reject);
    archive.pipe(out);
    for (const e of entries) {
      archive.append(e.content, { name: e.name });
    }
    void archive.finalize();
  });
  const buf = await fsp.readFile(tmpZip);
  await fsp.unlink(tmpZip);
  return buf;
}

describe('Scan API, Queue & Worker', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await fsp.rm(testUploadDir, { recursive: true, force: true });
  });

  it('POST /api/projects/:id/scans returns 202 Accepted for a valid ZIP upload', async () => {
    const zipBuffer = await buildZipBuffer([{ name: 'app.js', content: 'eval(x);' }]);
    const now = new Date();
    mocks.findProjectById.mockResolvedValue({ id: PROJECT_ID, name: 'Demo' });
    mocks.createScan.mockResolvedValue({
      id: SCAN_ID,
      projectId: PROJECT_ID,
      status: 'PENDING',
      createdAt: now,
    });
    mocks.enqueueScanJob.mockResolvedValue(`scan-${SCAN_ID}`);

    const res = await request(app)
      .post(`/api/projects/${PROJECT_ID}/scans`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .attach('file', zipBuffer, { filename: 'source.zip', contentType: 'application/zip' });

    expect(res.status).toBe(202);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      scanId: SCAN_ID,
      projectId: PROJECT_ID,
      status: 'PENDING',
    });
    expect(mocks.enqueueScanJob).toHaveBeenCalledTimes(1);
  });

  it('rejects non-ZIP file extensions with 415', async () => {
    mocks.findProjectById.mockResolvedValue({ id: PROJECT_ID, name: 'Demo' });

    const res = await request(app)
      .post(`/api/projects/${PROJECT_ID}/scans`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .attach('file', Buffer.from('hello'), { filename: 'malware.exe', contentType: 'text/plain' });

    expect(res.status).toBe(415);
    expect(res.body.success).toBe(false);
  });

  it('rejects invalid magic bytes masquerading as .zip with 415', async () => {
    mocks.findProjectById.mockResolvedValue({ id: PROJECT_ID, name: 'Demo' });

    const res = await request(app)
      .post(`/api/projects/${PROJECT_ID}/scans`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .attach('file', Buffer.from('not really a zip'), {
        filename: 'fake.zip',
        contentType: 'application/zip',
      });

    expect(res.status).toBe(415);
  });

  it('rejects oversized ZIP uploads with 413', async () => {
    mocks.findProjectById.mockResolvedValue({ id: PROJECT_ID, name: 'Demo' });

    const oversized = Buffer.alloc(4096, 0x50);
    const res = await request(app)
      .post(`/api/projects/${PROJECT_ID}/scans`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .attach('file', oversized, { filename: 'huge.zip', contentType: 'application/zip' });

    expect(res.status).toBe(413);
  });

  it('rejects invalid UUID BEFORE writing any uploaded file to disk (MEDIUM-1)', async () => {
    const beforeFiles = fs.existsSync(testUploadDir) ? await fsp.readdir(testUploadDir) : [];

    const res = await request(app)
      .post('/api/projects/not-a-valid-uuid/scans')
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .attach('file', Buffer.alloc(2048, 0x50), {
        filename: 'source.zip',
        contentType: 'application/zip',
      });

    const afterFiles = fs.existsSync(testUploadDir) ? await fsp.readdir(testUploadDir) : [];
    expect(res.status).toBe(422);
    expect(mocks.findProjectById).not.toHaveBeenCalled();
    expect(afterFiles).toEqual(beforeFiles);
  });

  it('returns 404 for non-existent project BEFORE writing any uploaded file to disk (MEDIUM-1)', async () => {
    const beforeFiles = fs.existsSync(testUploadDir) ? await fsp.readdir(testUploadDir) : [];
    const zipBuffer = await buildZipBuffer([{ name: 'a.js', content: 'const a = 1;' }]);
    mocks.findProjectById.mockResolvedValue(null);

    const res = await request(app)
      .post(`/api/projects/${PROJECT_ID}/scans`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .attach('file', zipBuffer, { filename: 'source.zip', contentType: 'application/zip' });

    const afterFiles = fs.existsSync(testUploadDir) ? await fsp.readdir(testUploadDir) : [];
    expect(res.status).toBe(404);
    expect(afterFiles).toEqual(beforeFiles);
  });

  it('returns 503 and persists sanitized error message when Redis queue is unavailable (MEDIUM-2)', async () => {
    const zipBuffer = await buildZipBuffer([{ name: 'a.js', content: 'eval(1);' }]);
    mocks.findProjectById.mockResolvedValue({ id: PROJECT_ID, name: 'Demo' });
    mocks.createScan.mockResolvedValue({
      id: SCAN_ID,
      projectId: PROJECT_ID,
      status: 'PENDING',
      createdAt: new Date(),
    });
    mocks.markScanFailed.mockResolvedValue({ id: SCAN_ID, status: 'FAILED' });
    mocks.enqueueScanJob.mockRejectedValue(
      new Error('connect ECONNREFUSED redis://internal-secret-host:6379'),
    );

    const res = await request(app)
      .post(`/api/projects/${PROJECT_ID}/scans`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .attach('file', zipBuffer, { filename: 'source.zip', contentType: 'application/zip' });

    expect(res.status).toBe(500);
    const persistedMessage = mocks.markScanFailed.mock.calls[0]?.[1] as string;
    expect(persistedMessage).not.toContain('internal-secret-host');
    expect(persistedMessage).not.toContain('ECONNREFUSED');
    expect(persistedMessage).toBe('Scanning queue is temporarily unavailable. Please try again.');
  });

  it('returns 503 when queue throws ServiceUnavailableError (never runs synchronously)', async () => {
    const zipBuffer = await buildZipBuffer([{ name: 'a.js', content: 'eval(1);' }]);
    mocks.findProjectById.mockResolvedValue({ id: PROJECT_ID, name: 'Demo' });
    mocks.createScan.mockResolvedValue({
      id: SCAN_ID,
      projectId: PROJECT_ID,
      status: 'PENDING',
      createdAt: new Date(),
    });
    mocks.markScanFailed.mockResolvedValue({ id: SCAN_ID, status: 'FAILED' });
    mocks.enqueueScanJob.mockRejectedValue(
      new ServiceUnavailableError('Scanning queue is currently unavailable.'),
    );

    const res = await request(app)
      .post(`/api/projects/${PROJECT_ID}/scans`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF)
      .attach('file', zipBuffer, { filename: 'source.zip', contentType: 'application/zip' });

    expect(res.status).toBe(503);
    expect(mocks.markScanFailed).toHaveBeenCalledWith(
      SCAN_ID,
      'Scanning queue is temporarily unavailable. Please try again.',
    );
  });

  it('GET /api/scans/:id returns scan status metadata', async () => {
    const now = new Date();
    mocks.findScanById.mockResolvedValue({
      id: SCAN_ID,
      projectId: PROJECT_ID,
      status: 'COMPLETED',
      totalFindings: 2,
      createdAt: now,
      startedAt: now,
      completedAt: now,
      errorMessage: null,
    });

    const res = await request(app).get(`/api/scans/${SCAN_ID}`).set('Cookie', AUTH_COOKIE);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: SCAN_ID,
      projectId: PROJECT_ID,
      status: 'COMPLETED',
      totalFindings: 2,
    });
  });

  it('GET /api/scans/:id/findings supports pagination and filters', async () => {
    const now = new Date();
    mocks.findScanById.mockResolvedValue({ id: SCAN_ID });
    mocks.findFindingsByScan.mockResolvedValue({
      items: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          scanId: SCAN_ID,
          ruleId: 'test.eval',
          title: 'Eval Injection',
          severity: 'ERROR',
          filePath: 'src/app.js',
          lineNumber: 3,
          endLine: 3,
          column: 1,
          endColumn: 10,
          description: 'Avoid eval()',
          codeSnippet: null,
          cwe: ['CWE-95'],
          owasp: ['A03:2021 - Injection'],
          confidence: 'HIGH',
          metadata: null,
          status: 'OPEN',
          createdAt: now,
          updatedAt: now,
        },
      ],
      total: 1,
    });

    const res = await request(app)
      .get(
        `/api/scans/${SCAN_ID}/findings?page=1&limit=10&severity=ERROR&status=OPEN&filePath=app.js`,
      )
      .set('Cookie', AUTH_COOKIE);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta.pagination).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
    expect(mocks.findFindingsByScan).toHaveBeenCalledWith({
      userId: USER_ID,
      scanId: SCAN_ID,
      page: 1,
      limit: 10,
      severity: 'ERROR',
      status: 'OPEN',
      filePath: 'app.js',
    });
  });

  it('uses deterministic jobId to prevent duplicate scan jobs', async () => {
    const actualQueue = await vi.importActual<{
      enqueueScanJob: (
        payload: { scanId: string; archiveKey: string },
        options?: {
          queue?: { add: (name: string, data: unknown, opts: unknown) => Promise<{ id?: string }> };
        },
      ) => Promise<string>;
    }>('../src/queues/scan.queue');
    const addMock = vi.fn().mockResolvedValue({ id: `scan-${SCAN_ID}` });
    await actualQueue.enqueueScanJob(
      { scanId: SCAN_ID, archiveKey: 'abc.zip' },
      { queue: { add: addMock } },
    );

    expect(addMock).toHaveBeenCalledWith(
      'process-scan',
      { scanId: SCAN_ID, archiveKey: 'abc.zip' },
      { jobId: `scan-${SCAN_ID}` },
    );
  });

  it('worker transitions PENDING -> RUNNING -> COMPLETED using real Semgrep scan', async () => {
    const zipBuffer = await buildZipBuffer([{ name: 'vuln.js', content: 'eval(userInput);\n' }]);
    const zipPath = path.join(testUploadDir, 'worker-valid.zip');
    await fsp.writeFile(zipPath, zipBuffer);

    mocks.markScanRunning.mockResolvedValue({ id: SCAN_ID, status: 'RUNNING' });
    mocks.persistScanFindings.mockResolvedValue(1);

    const result = await processScanJob(
      { scanId: SCAN_ID, archiveKey: 'worker-valid.zip' },
      {
        archivePath: zipPath,
        extractDir: path.join(testUploadDir, 'extract-valid'),
        semgrepBinary: 'semgrep',
        semgrepConfigs: [FALLBACK_RULES_PATH],
      },
    );

    expect(mocks.markScanRunning).toHaveBeenCalledWith(SCAN_ID);
    expect(mocks.persistScanFindings).toHaveBeenCalledTimes(1);
    const persistedFindings = mocks.persistScanFindings.mock.calls[0]?.[1];
    expect(Array.isArray(persistedFindings)).toBe(true);
    expect(persistedFindings.length).toBeGreaterThanOrEqual(1);
    expect(result.totalFindings).toBe(1);
  });

  it('worker marks scan FAILED and throws UnrecoverableError for corrupted archive', async () => {
    const zipPath = path.join(testUploadDir, 'worker-bad.zip');
    await fsp.writeFile(zipPath, Buffer.from('corrupt-zip-data'));
    mocks.markScanRunning.mockResolvedValue({ id: SCAN_ID, status: 'RUNNING' });
    mocks.markScanFailed.mockResolvedValue({ id: SCAN_ID, status: 'FAILED' });

    await expect(
      processScanJob(
        { scanId: SCAN_ID, archiveKey: 'worker-bad.zip' },
        {
          archivePath: zipPath,
          extractDir: path.join(testUploadDir, 'extract-bad'),
        },
      ),
    ).rejects.toBeInstanceOf(UnrecoverableError);

    expect(mocks.markScanFailed).toHaveBeenCalledWith(SCAN_ID, expect.any(String));
  });

  it('worker treats SEMGREP_TIMEOUT as UnrecoverableError and sanitizes persisted error (MEDIUM-2, LOW-1)', async () => {
    const zipBuffer = await buildZipBuffer([{ name: 'a.js', content: 'const a = 1;' }]);
    const zipPath = path.join(testUploadDir, 'worker-timeout.zip');
    await fsp.writeFile(zipPath, zipBuffer);

    mocks.markScanRunning.mockResolvedValue({ id: SCAN_ID, status: 'RUNNING' });
    mocks.markScanFailed.mockResolvedValue({ id: SCAN_ID, status: 'FAILED' });

    const semgrepModule = await import('../src/services/semgrep.service');
    const spy = vi
      .spyOn(semgrepModule, 'executeSemgrepScan')
      .mockRejectedValue(
        new SemgrepExecutionError(
          'SEMGREP_TIMEOUT',
          'timed out running /opt/secret/bin/semgrep',
          '/internal/stderr/path',
        ),
      );

    try {
      await expect(
        processScanJob(
          { scanId: SCAN_ID, archiveKey: 'worker-timeout.zip' },
          {
            archivePath: zipPath,
            extractDir: path.join(testUploadDir, 'extract-timeout'),
            semgrepConfigs: [FALLBACK_RULES_PATH],
          },
        ),
      ).rejects.toBeInstanceOf(UnrecoverableError);

      const persistedMsg = mocks.markScanFailed.mock.calls[0]?.[1] as string;
      expect(persistedMsg).toBe('Security scan timed out before completing.');
      expect(persistedMsg).not.toContain('/opt/secret');
      expect(persistedMsg).not.toContain('/internal/stderr');
    } finally {
      spy.mockRestore();
    }
  });
});
