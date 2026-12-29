import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { disconnectPrisma, env, prisma } from '../src/config';
import { processScanJob } from '../src/workers/scan.worker';

const FALLBACK_RULES_PATH = path.resolve(__dirname, '../rules/js-security-fallback.yml');

async function buildSampleZip(): Promise<Buffer> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'securelens-auth-zip-'));
  const zipPath = path.join(dir, 'sample.zip');
  try {
    await new Promise<void>((resolve, reject) => {
      const out = fs.createWriteStream(zipPath);
      const archive = new ZipArchive({ zlib: { level: 9 } });
      out.on('close', () => resolve());
      out.on('error', reject);
      archive.on('error', reject);
      archive.pipe(out);
      archive.append('const x = req.query.cmd;\neval(x);\n', { name: 'app.js' });
      void archive.finalize();
    });
    return await fsp.readFile(zipPath);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

describe('Auth, Sessions, CSRF, Rate Limiting & User A/B Isolation (Integration)', () => {
  const app = createApp();
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
  const emailA = `user-a-${suffix}@example.com`;
  const emailB = `user-b-${suffix}@example.com`;
  const password = 'StrongTestPassword!99';

  const agentA = request.agent(app);
  const agentB = request.agent(app);

  let csrfA = '';
  let csrfB = '';
  let userAId = '';
  let userBId = '';
  let projectAId = '';
  let scanAId = '';
  let findingAId = '';
  let uploadedArchiveKey = '';
  let legacyProjectId = '';

  afterAll(async () => {
    // Clean up ONLY test-created rows and the uploaded test ZIP (never touch existing DB rows).
    if (uploadedArchiveKey) {
      const archiveFile = path.join(path.resolve(env.UPLOAD_DIR), uploadedArchiveKey);
      await fsp.unlink(archiveFile).catch(() => undefined);
    }
    if (legacyProjectId) {
      await prisma.project.deleteMany({ where: { id: legacyProjectId } });
    }
    if (userAId) {
      await prisma.user.deleteMany({ where: { id: userAId } });
    }
    if (userBId) {
      await prisma.user.deleteMany({ where: { id: userBId } });
    }
    await disconnectPrisma();
  });

  it('rejects unauthenticated requests to all 11 business endpoints with 401', async () => {
    const fakeId = '00000000-0000-4000-8000-000000000001';
    const checks = [
      request(app).get('/api/auth/me'),
      request(app).post('/api/projects').send({ name: 'NoAuth' }),
      request(app).get('/api/projects'),
      request(app).get(`/api/projects/${fakeId}`),
      request(app).post(`/api/projects/${fakeId}/scans`),
      request(app).get(`/api/scans/${fakeId}`),
      request(app).get(`/api/scans/${fakeId}/findings`),
      request(app).patch(`/api/findings/${fakeId}`).send({ status: 'RESOLVED' }),
      request(app).post(`/api/findings/${fakeId}/ai/explain`),
      request(app).post(`/api/findings/${fakeId}/ai/fix`),
      request(app).get(`/api/findings/${fakeId}/ai`),
      request(app).get('/api/dashboard/stats'),
    ];
    for (const reqPromise of checks) {
      const res = await reqPromise;
      expect(res.status).toBe(401);
    }
  });

  it('registers User A, hashes password with Argon2id, rejects duplicate email, and rotates session on login', async () => {
    const reg = await agentA
      .post('/api/auth/register')
      .send({ name: 'Alice Tester', email: emailA, password });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.email).toBe(emailA);
    expect(reg.body.data.user.passwordHash).toBeUndefined();
    expect(typeof reg.body.data.csrfToken).toBe('string');

    const cookiesAfterRegister = reg.headers['set-cookie'] as string[];
    expect(cookiesAfterRegister.some((c) => c.includes('HttpOnly'))).toBe(true);
    expect(cookiesAfterRegister.some((c) => c.includes('SameSite=Lax'))).toBe(true);

    userAId = reg.body.data.user.id;
    const userRecord = await prisma.user.findUniqueOrThrow({ where: { id: userAId } });
    expect(userRecord.passwordHash.startsWith('$argon2id$')).toBe(true);

    // Duplicate registration rejected cleanly with 409.
    const dup = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Alice Clone', email: emailA.toUpperCase(), password });
    expect(dup.status).toBe(409);

    // Wrong password rejected with generic 401.
    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: emailA, password: 'WrongPassword123' });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.error.message).toBe('Invalid email or password.');

    // Session ID rotation check: logging in replaces prior session cookie & deletes old row.
    const sessionsBefore = await prisma.session.findMany({ where: { userId: userAId } });
    expect(sessionsBefore).toHaveLength(1);
    const oldTokenHash = sessionsBefore[0]!.tokenHash;

    const loginRes = await agentA.post('/api/auth/login').send({ email: emailA, password });
    expect(loginRes.status).toBe(200);
    csrfA = loginRes.body.data.csrfToken;

    const sessionsAfter = await prisma.session.findMany({ where: { userId: userAId } });
    expect(sessionsAfter).toHaveLength(1);
    expect(sessionsAfter[0]!.tokenHash).not.toBe(oldTokenHash);

    // GET /api/auth/me persists session cleanly.
    const meRes = await agentA.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.id).toBe(userAId);
  });

  it('enforces CSRF header and Origin protection on state-changing requests', async () => {
    // Missing CSRF header -> 403
    const noCsrf = await agentA.post('/api/projects').send({ name: 'NoCSRF' });
    expect(noCsrf.status).toBe(403);

    // Wrong CSRF header -> 403
    const badCsrf = await agentA
      .post('/api/projects')
      .set('X-CSRF-Token', 'forged-token')
      .send({ name: 'BadCSRF' });
    expect(badCsrf.status).toBe(403);

    // Cross-origin Origin header -> 403
    const badOrigin = await agentA
      .post('/api/projects')
      .set('Origin', 'https://evil.example.com')
      .set('X-CSRF-Token', csrfA)
      .send({ name: 'EvilOrigin' });
    expect(badOrigin.status).toBe(403);
  });

  it('allows User A to create project, upload ZIP, run Semgrep worker, inspect findings, and see stats', async () => {
    const createRes = await agentA
      .post('/api/projects')
      .set('X-CSRF-Token', csrfA)
      .send({ name: 'Alice Private API', description: 'Internal service' });
    expect(createRes.status).toBe(201);
    projectAId = createRes.body.data.id;

    // Mock enqueue only if Redis isn't desired? Actually Redis is running, OR spy on enqueue so worker runs deterministically inline.
    const queueMod = await import('../src/queues/scan.queue');
    const enqueueSpy = vi.spyOn(queueMod, 'enqueueScanJob').mockResolvedValueOnce('mock-job-id');

    const zipBuf = await buildSampleZip();
    const uploadRes = await agentA
      .post(`/api/projects/${projectAId}/scans`)
      .set('X-CSRF-Token', csrfA)
      .attach('file', zipBuf, { filename: 'alice.zip', contentType: 'application/zip' });
    enqueueSpy.mockRestore();

    expect(uploadRes.status).toBe(202);
    scanAId = uploadRes.body.data.scanId;

    const scanRecord = await prisma.scan.findUniqueOrThrow({ where: { id: scanAId } });
    uploadedArchiveKey = scanRecord.archiveKey ?? '';

    // Run actual Semgrep scan via worker processor.
    await processScanJob(
      { scanId: scanAId, archiveKey: uploadedArchiveKey },
      { semgrepBinary: 'semgrep', semgrepConfigs: [FALLBACK_RULES_PATH] },
    );

    const statusRes = await agentA.get(`/api/scans/${scanAId}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.status).toBe('COMPLETED');
    expect(statusRes.body.data.totalFindings).toBeGreaterThanOrEqual(1);

    const findingsRes = await agentA.get(`/api/scans/${scanAId}/findings`);
    expect(findingsRes.status).toBe(200);
    expect(findingsRes.body.data.length).toBeGreaterThanOrEqual(1);
    findingAId = findingsRes.body.data[0].id;

    const aiGetA = await agentA.get(`/api/findings/${findingAId}/ai`);
    expect(aiGetA.status).toBe(200);

    // Trigger AI explanation & fix for User A (stub enqueueAIJob so test is deterministic and doesn't consume quota).
    const aiQueueMod = await import('../src/queues/ai.queue');
    const aiEnqueueSpy = vi.spyOn(aiQueueMod, 'enqueueAIJob').mockResolvedValue('mock-ai-job-id');
    try {
      const explainA = await agentA
        .post(`/api/findings/${findingAId}/ai/explain`)
        .set('X-CSRF-Token', csrfA);
      expect(explainA.status).toBe(202);

      const fixA = await agentA
        .post(`/api/findings/${findingAId}/ai/fix`)
        .set('X-CSRF-Token', csrfA);
      expect(fixA.status).toBe(202);
    } finally {
      aiEnqueueSpy.mockRestore();
    }

    const statsA = await agentA.get('/api/dashboard/stats');
    expect(statsA.status).toBe(200);
    expect(statsA.body.data.totalProjects).toBe(1);
    expect(statsA.body.data.totalScans).toBe(1);
    expect(statsA.body.data.completedScans).toBe(1);
    expect(statsA.body.data.totalVulnerabilities).toBeGreaterThanOrEqual(1);
  });

  it('registers User B, confirms empty workspace, and blocks ALL cross-user access to User A and legacy data', async () => {
    // Also verify a legacy project (userId = null) is inaccessible to User B.
    const legacy = await prisma.project.create({
      data: { name: `__legacy_unassigned_${suffix}__`, userId: null },
    });
    legacyProjectId = legacy.id;

    const regB = await agentB
      .post('/api/auth/register')
      .send({ name: 'Bob Tester', email: emailB, password });
    expect(regB.status).toBe(201);
    userBId = regB.body.data.user.id;
    csrfB = regB.body.data.csrfToken;

    // Bob sees completely empty dashboard and project list.
    const projectsB = await agentB.get('/api/projects');
    expect(projectsB.status).toBe(200);
    expect(projectsB.body.data).toEqual([]);

    const statsB = await agentB.get('/api/dashboard/stats');
    expect(statsB.status).toBe(200);
    expect(statsB.body.data).toMatchObject({
      totalProjects: 0,
      totalScans: 0,
      completedScans: 0,
      failedScans: 0,
      totalVulnerabilities: 0,
      recentScans: [],
      recentProjects: [],
    });

    // Cross-user IDOR checks -> ALL return 404 (no resource existence leakage).
    const uploadsBefore = await fsp.readdir(path.resolve(env.UPLOAD_DIR));
    const zipBuf = await buildSampleZip();

    expect((await agentB.get(`/api/projects/${projectAId}`)).status).toBe(404);
    expect((await agentB.get(`/api/projects/${legacyProjectId}`)).status).toBe(404);
    expect(
      (
        await agentB
          .post(`/api/projects/${projectAId}/scans`)
          .set('X-CSRF-Token', csrfB)
          .attach('file', zipBuf, { filename: 'bob.zip', contentType: 'application/zip' })
      ).status,
    ).toBe(404);

    // Ensure Bob's rejected upload wrote zero bytes to uploads/.
    const uploadsAfter = await fsp.readdir(path.resolve(env.UPLOAD_DIR));
    expect(uploadsAfter).toEqual(uploadsBefore);

    expect((await agentB.get(`/api/scans/${scanAId}`)).status).toBe(404);
    expect((await agentB.get(`/api/scans/${scanAId}/findings`)).status).toBe(404);
    expect(
      (
        await agentB
          .patch(`/api/findings/${findingAId}`)
          .set('X-CSRF-Token', csrfB)
          .send({ status: 'IGNORED' })
      ).status,
    ).toBe(404);
    expect((await agentB.get(`/api/findings/${findingAId}/ai`)).status).toBe(404);
    expect(
      (await agentB.post(`/api/findings/${findingAId}/ai/explain`).set('X-CSRF-Token', csrfB))
        .status,
    ).toBe(404);
    expect(
      (await agentB.post(`/api/findings/${findingAId}/ai/fix`).set('X-CSRF-Token', csrfB)).status,
    ).toBe(404);

    // Verify Alice's finding status was NOT tampered with.
    const unchangedFinding = await prisma.finding.findUniqueOrThrow({ where: { id: findingAId } });
    expect(unchangedFinding.status).toBe('OPEN');
  });

  it('rejects expired and invalid sessions and invalidates session on logout', async () => {
    const invalidCookieRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', 'securelens_session=invalid-bogus-token-1234567890');
    expect(invalidCookieRes.status).toBe(401);

    // Expire User B's session in DB and confirm 401.
    await prisma.session.updateMany({
      where: { userId: userBId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    expect((await agentB.get('/api/auth/me')).status).toBe(401);
    expect((await agentB.get('/api/projects')).status).toBe(401);

    // Logout User A cleanly and verify subsequent requests fail with 401.
    const logoutRes = await agentA.post('/api/auth/logout').set('X-CSRF-Token', csrfA);
    expect(logoutRes.status).toBe(200);
    expect((await agentA.get('/api/auth/me')).status).toBe(401);
    expect((await agentA.get('/api/projects')).status).toBe(401);
  });

  it('rate-limits repeated failed login attempts with 429', async () => {
    let saw429 = false;
    for (let i = 0; i < 12; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: 'WrongPassword123' });
      if (res.status === 429) {
        saw429 = true;
        break;
      }
    }
    expect(saw429).toBe(true);
  });
});
