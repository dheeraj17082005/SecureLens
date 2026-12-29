import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ArchiveSecurityError,
  extractArchiveSecurely,
  validateArchiveEntryPath,
} from '../src/services/archive.service';

interface ZipEntrySpec {
  name: string;
  content: string | Buffer;
  mode?: number;
}

async function createZip(zipPath: string, entries: ZipEntrySpec[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = new ZipArchive({ zlib: { level: 9 } });

    output.on('close', () => resolve());
    output.on('error', reject);
    archive.on('error', reject);

    archive.pipe(output);
    for (const entry of entries) {
      archive.append(entry.content, {
        name: entry.name,
        mode: entry.mode,
      });
    }
    void archive.finalize();
  });
}

const DEFAULT_LIMITS = {
  maxExtractedSizeBytes: 5 * 1024 * 1024,
  maxEntries: 50,
  maxFileSizeBytes: 2 * 1024 * 1024,
  maxCompressionRatio: 100,
};

describe('archive.service', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'securelens-archive-test-'));
  });

  afterEach(async () => {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  });

  it('extracts a valid nested ZIP archive safely', async () => {
    const zipPath = path.join(tmpDir, 'valid.zip');
    const extractDir = path.join(tmpDir, 'out');
    await createZip(zipPath, [
      { name: 'src/index.js', content: 'console.log("ok");\n' },
      { name: 'src/utils/helper.js', content: 'module.exports = {};\n' },
    ]);

    const result = await extractArchiveSecurely(zipPath, extractDir, DEFAULT_LIMITS);
    expect(result.extractedFiles).toBe(2);
    expect(result.totalExtractedBytes).toBeGreaterThan(0);

    const content = await fsp.readFile(path.join(extractDir, 'src/index.js'), 'utf8');
    expect(content).toContain('console.log');
  });

  it('rejects ZIP-slip path traversal entries', () => {
    expect(() => validateArchiveEntryPath('../../etc/passwd', tmpDir)).toThrow(
      ArchiveSecurityError,
    );
    expect(() => validateArchiveEntryPath('..\\..\\windows\\system32\\cmd.exe', tmpDir)).toThrow(
      ArchiveSecurityError,
    );
  });

  it('rejects absolute paths and null bytes', () => {
    expect(() => validateArchiveEntryPath('/etc/passwd', tmpDir)).toThrow(ArchiveSecurityError);
    expect(() => validateArchiveEntryPath('C:/Windows/win.ini', tmpDir)).toThrow(
      ArchiveSecurityError,
    );
    expect(() => validateArchiveEntryPath('safe.js\0.txt', tmpDir)).toThrow(ArchiveSecurityError);
  });

  it('rejects archives containing symbolic links', async () => {
    const zipPath = path.join(tmpDir, 'symlink.zip');
    const extractDir = path.join(tmpDir, 'out');
    await new Promise<void>((resolve, reject) => {
      const output = fs.createWriteStream(zipPath);
      const archive = new ZipArchive({ zlib: { level: 9 } });
      output.on('close', () => resolve());
      output.on('error', reject);
      archive.on('error', reject);
      archive.pipe(output);
      archive.symlink('evil-link', '/etc/passwd');
      void archive.finalize();
    });

    await expect(extractArchiveSecurely(zipPath, extractDir, DEFAULT_LIMITS)).rejects.toMatchObject(
      { code: 'ARCHIVE_SYMLINK_REJECTED' },
    );
  });

  it('rejects archives exceeding maximum entry count', async () => {
    const zipPath = path.join(tmpDir, 'many-entries.zip');
    const extractDir = path.join(tmpDir, 'out');
    await createZip(zipPath, [
      { name: 'a.js', content: '1' },
      { name: 'b.js', content: '2' },
      { name: 'c.js', content: '3' },
    ]);

    await expect(
      extractArchiveSecurely(zipPath, extractDir, { ...DEFAULT_LIMITS, maxEntries: 2 }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_TOO_MANY_ENTRIES' });
  });

  it('rejects archives exceeding maximum total extracted size', async () => {
    const zipPath = path.join(tmpDir, 'too-big.zip');
    const extractDir = path.join(tmpDir, 'out');
    await createZip(zipPath, [
      { name: 'a.bin', content: crypto.randomBytes(4096) },
      { name: 'b.bin', content: crypto.randomBytes(4096) },
    ]);

    await expect(
      extractArchiveSecurely(zipPath, extractDir, {
        ...DEFAULT_LIMITS,
        maxExtractedSizeBytes: 5000,
      }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_TOTAL_SIZE_EXCEEDED' });
  });

  it('rejects high compression ratio ZIP bombs', async () => {
    const zipPath = path.join(tmpDir, 'bomb.zip');
    const extractDir = path.join(tmpDir, 'out');
    // 500 KB of repeated zeros compresses extremely tightly (>100:1).
    await createZip(zipPath, [{ name: 'zeros.txt', content: Buffer.alloc(500 * 1024, 0) }]);

    await expect(
      extractArchiveSecurely(zipPath, extractDir, {
        ...DEFAULT_LIMITS,
        maxCompressionRatio: 20,
      }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_ZIP_BOMB_RATIO' });
  });

  it('rejects corrupted archives and cleans up temporary directory', async () => {
    const zipPath = path.join(tmpDir, 'corrupt.zip');
    const extractDir = path.join(tmpDir, 'out');
    await fsp.writeFile(zipPath, Buffer.from('not-a-valid-zip-archive'));

    await expect(extractArchiveSecurely(zipPath, extractDir, DEFAULT_LIMITS)).rejects.toThrow(
      ArchiveSecurityError,
    );
    expect(fs.existsSync(extractDir)).toBe(false);
  });
});
