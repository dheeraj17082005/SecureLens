import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SemgrepExecutionError,
  executeSemgrepScan,
  parseSemgrepOutput,
} from '../src/services/semgrep.service';

const FALLBACK_RULES_PATH = path.resolve(__dirname, '../rules/js-security-fallback.yml');
const CUSTOM_RULES_PATH = path.resolve(__dirname, '../rules/securelens-security.yml');

describe('semgrep.service', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'securelens-semgrep-test-'));
  });

  afterEach(async () => {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  });

  it('parses valid Semgrep JSON, maps severities, normalizes paths, and deduplicates', () => {
    const targetDir = '/tmp/securelens-scan-123/source';
    const raw = JSON.stringify({
      version: '1.190.0',
      results: [
        {
          check_id: 'javascript.lang.security.detect-child-process',
          path: `${targetDir}/src/app.js`,
          start: { line: 10, col: 3 },
          end: { line: 10, col: 25 },
          extra: {
            message: 'Command injection risk.',
            severity: 'ERROR',
            lines: 'requires login',
            metadata: {
              cwe: ['CWE-78'],
              owasp: ['A03:2021 - Injection'],
              confidence: 'HIGH',
            },
          },
        },
        // Duplicate of same rule/file/line/col
        {
          check_id: 'javascript.lang.security.detect-child-process',
          path: `${targetDir}/src/app.js`,
          start: { line: 10, col: 3 },
          end: { line: 10, col: 25 },
          extra: {
            message: 'Duplicate finding',
            severity: 'ERROR',
          },
        },
        // Minimal optional metadata + warning severity
        {
          check_id: 'custom.warn.rule',
          path: 'lib/util.js',
          start: { line: 4 },
          extra: {
            severity: 'WARNING',
          },
        },
      ],
    });

    const parsed = parseSemgrepOutput(raw, targetDir);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      ruleId: 'javascript.lang.security.detect-child-process',
      severity: 'ERROR',
      filePath: 'src/app.js',
      lineNumber: 10,
      codeSnippet: null, // "requires login" is sanitized
      cwe: ['CWE-78'],
      owasp: ['A03:2021 - Injection'],
      confidence: 'HIGH',
    });
    expect(parsed[1]).toMatchObject({
      ruleId: 'custom.warn.rule',
      severity: 'WARNING',
      filePath: 'lib/util.js',
      lineNumber: 4,
      cwe: [],
      owasp: [],
      confidence: null,
    });
  });

  it('handles empty scan results cleanly', () => {
    const parsed = parseSemgrepOutput(JSON.stringify({ results: [] }), tmpDir);
    expect(parsed).toEqual([]);
  });

  it('redacts secrets in codeSnippet and description before DB persistence (HIGH-1)', () => {
    const raw = JSON.stringify({
      results: [
        {
          check_id: 'securelens-hardcoded-credential-variable',
          path: 'src/config.js',
          start: { line: 2, col: 1 },
          end: { line: 2, col: 45 },
          extra: {
            message: 'Hardcoded secret found: apiKey = "sk-live-fake-audit-token-1234567890"',
            severity: 'WARNING',
            lines: 'const dbPassword = "super-fake-audit-password-999";',
            metadata: { cwe: ['CWE-798'], category: 'security' },
          },
        },
        {
          check_id: 'javascript.express.security.generic',
          path: 'src/service.js',
          start: { line: 5, col: 1 },
          extra: {
            message: 'Issue near token',
            severity: 'ERROR',
            lines: 'const clientSecret = "fake-client-secret-value-abcdef";',
          },
        },
      ],
    });

    const parsed = parseSemgrepOutput(raw, tmpDir);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.codeSnippet).not.toContain('super-fake-audit-password-999');
    expect(parsed[0]?.codeSnippet).toContain('[REDACTED_SECRET]');
    expect(parsed[0]?.description).not.toContain('sk-live-fake-audit-token-1234567890');
    expect(parsed[0]?.description).toContain('[REDACTED_SECRET]');
    expect(parsed[1]?.codeSnippet).not.toContain('fake-client-secret-value-abcdef');
    expect(parsed[1]?.codeSnippet).toContain('[REDACTED_SECRET]');
  });

  it('removes private per-scan Semgrep temp directory after completion and failure (LOW-1)', async () => {
    const before = new Set(
      (await fsp.readdir(os.tmpdir())).filter((name) => name.startsWith('securelens-semgrep-')),
    );

    await expect(
      executeSemgrepScan({
        binary: 'nonexistent-semgrep-binary-xyz',
        configs: [FALLBACK_RULES_PATH],
        targetDir: tmpDir,
        timeoutMs: 5000,
        maxOutputBytes: 1024 * 1024,
      }),
    ).rejects.toMatchObject({ code: 'SEMGREP_SPAWN_ERROR' });

    const after = (await fsp.readdir(os.tmpdir())).filter(
      (name) => name.startsWith('securelens-semgrep-') && !before.has(name),
    );
    expect(after).toEqual([]);
  });

  it('runs actual Semgrep CLI against a vulnerable JS fixture', async () => {
    const vulnFile = path.join(tmpDir, 'vulnerable.js');
    await fsp.writeFile(
      vulnFile,
      [
        "const child_process = require('child_process');",
        'function runUserCommand(input) {',
        '  eval(input);',
        '  child_process.exec(input);',
        '}',
        'module.exports = { runUserCommand };',
      ].join('\n'),
    );

    const findings = await executeSemgrepScan({
      binary: 'semgrep',
      configs: [FALLBACK_RULES_PATH],
      targetDir: tmpDir,
      timeoutMs: 30_000,
      maxOutputBytes: 10 * 1024 * 1024,
    });

    expect(findings.length).toBeGreaterThanOrEqual(2);
    for (const f of findings) {
      expect(f.filePath).toBe('vulnerable.js');
      expect(path.isAbsolute(f.filePath)).toBe(false);
    }
    expect(findings.some((f) => f.ruleId.includes('eval'))).toBe(true);
    expect(findings.some((f) => f.ruleId.includes('child-process'))).toBe(true);
  });

  it('rejects when Semgrep binary fails to spawn', async () => {
    await expect(
      executeSemgrepScan({
        binary: 'nonexistent-semgrep-binary-xyz',
        configs: [FALLBACK_RULES_PATH],
        targetDir: tmpDir,
        timeoutMs: 5000,
        maxOutputBytes: 1024 * 1024,
      }),
    ).rejects.toMatchObject({ code: 'SEMGREP_SPAWN_ERROR' });
  });

  it('rejects on scanner timeout', async () => {
    await expect(
      executeSemgrepScan({
        binary: process.execPath,
        configs: [FALLBACK_RULES_PATH],
        targetDir: tmpDir,
        timeoutMs: 10,
        maxOutputBytes: 1024 * 1024,
      }),
    ).rejects.toBeInstanceOf(SemgrepExecutionError);
  });

  it('detects mysql2 SQLi and hardcoded credentials without flagging safe code', async () => {
    await fsp.writeFile(
      path.join(tmpDir, 'vuln.js'),
      [
        "const express = require('express');",
        "const mysql = require('mysql2');",
        'const router = express.Router();',
        'const db = mysql.createConnection({ host: "localhost" });',
        'const JWT_SECRET = "fake-test-jwt-secret-value-123";',
        'const DB_CFG = { password: "FakePassword_TestValue!" };',
        "router.get('/u', (req, res) => {",
        '  const username = req.query.username;',
        '  const q = "SELECT id FROM users WHERE username = \'" + username + "\'";',
        '  db.query(q, (e, r) => res.json(r));',
        '});',
        'module.exports = { router, JWT_SECRET, DB_CFG };',
      ].join('\n'),
    );

    await fsp.writeFile(
      path.join(tmpDir, 'safe.js'),
      [
        "const mysql = require('mysql2');",
        'const db = mysql.createConnection({ host: "localhost", password: process.env.DB_PASSWORD });',
        'const JWT_SECRET = process.env.JWT_SECRET;',
        'const EXAMPLE_API_KEY = "your-api-key-here";',
        'function getUser(req, res) {',
        '  db.query("SELECT id FROM users WHERE id = ?", [req.query.id], (e, r) => res.json(r));',
        '}',
        'module.exports = { getUser, JWT_SECRET, EXAMPLE_API_KEY };',
      ].join('\n'),
    );

    const findings = await executeSemgrepScan({
      binary: 'semgrep',
      configs: [CUSTOM_RULES_PATH],
      targetDir: tmpDir,
      timeoutMs: 30_000,
      maxOutputBytes: 10 * 1024 * 1024,
    });

    expect(findings.filter((f) => f.filePath === 'safe.js')).toHaveLength(0);
    expect(findings.some((f) => f.ruleId === 'securelens-sqli-mysql2-taint')).toBe(true);
    expect(findings.some((f) => f.ruleId === 'securelens-hardcoded-credential-variable')).toBe(
      true,
    );
    expect(findings.some((f) => f.ruleId === 'securelens-hardcoded-credential-property')).toBe(
      true,
    );
    for (const f of findings) {
      expect(f.ruleId).not.toMatch(/Users\./i);
    }
    expect(findings).toHaveLength(3);
  });
});
