import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';

export interface ArchiveLimits {
  maxExtractedSizeBytes: number;
  maxEntries: number;
  maxFileSizeBytes: number;
  maxCompressionRatio: number;
}

export interface ExtractArchiveResult {
  extractedFiles: number;
  totalExtractedBytes: number;
  destinationDir: string;
}

export class ArchiveSecurityError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ArchiveSecurityError';
    this.code = code;
  }
}

const UNIX_FILE_TYPE_MASK = 0o170000;
const UNIX_SYMLINK = 0o120000;
const UNIX_REGULAR_FILE = 0o100000;
const UNIX_DIRECTORY = 0o040000;
const ENCRYPTED_BIT_FLAG = 0x1;

// Small entries (e.g. blank text/config files) can legitimately compress highly without being a zip bomb.
const MIN_UNCOMPRESSED_BYTES_FOR_RATIO_CHECK = 1024;

/**
 * Checks whether a file begins with a valid ZIP signature (local file header, empty archive, or spanned archive).
 */
export async function hasZipMagicBytes(filePath: string): Promise<boolean> {
  const handle = await fsp.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(4);
    const { bytesRead } = await handle.read(buffer, 0, 4, 0);
    if (bytesRead < 4) {
      return false;
    }
    const sig = buffer.readUInt32LE(0);
    return sig === 0x04034b50 || sig === 0x06054b50 || sig === 0x08074b50;
  } finally {
    await handle.close();
  }
}

/**
 * Normalizes and validates a raw ZIP entry path against null bytes, absolute paths,
 * drive letters, and directory traversal segments before joining with the target directory.
 */
export function validateArchiveEntryPath(rawFileName: string, destinationRoot: string): string {
  if (rawFileName.includes('\0')) {
    throw new ArchiveSecurityError(
      'ARCHIVE_NULL_BYTE',
      'Archive entry contains a disallowed null byte.',
    );
  }

  // Normalize Windows backslashes so traversal patterns like ..\..\etc\passwd are always caught.
  const normalizedSeparators = rawFileName.replace(/\\/g, '/');

  if (
    normalizedSeparators.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalizedSeparators) ||
    normalizedSeparators.startsWith('//')
  ) {
    throw new ArchiveSecurityError(
      'ARCHIVE_ABSOLUTE_PATH',
      `Archive entry uses a disallowed absolute path: ${rawFileName}`,
    );
  }

  const segments = normalizedSeparators.split('/').filter((segment) => segment.length > 0);
  for (const segment of segments) {
    if (segment === '..') {
      throw new ArchiveSecurityError(
        'ARCHIVE_PATH_TRAVERSAL',
        `Archive entry attempts directory traversal: ${rawFileName}`,
      );
    }
  }

  const resolvedRoot = path.resolve(destinationRoot);
  const resolvedTarget = path.resolve(resolvedRoot, normalizedSeparators);
  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;

  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(rootPrefix)) {
    throw new ArchiveSecurityError(
      'ARCHIVE_ZIP_SLIP',
      `Archive entry escapes the extraction directory: ${rawFileName}`,
    );
  }

  return resolvedTarget;
}

function assertNotSpecialOrSymlink(entry: yauzl.Entry): void {
  // High 16 bits contain Unix file mode bits when created by Unix tools (versionMadeBy >> 8 === 3).
  const createdByUnix = entry.versionMadeBy >> 8 === 3;
  const unixMode = (entry.externalFileAttributes >>> 16) & 0xffff;
  const fileType = unixMode & UNIX_FILE_TYPE_MASK;

  if (fileType === UNIX_SYMLINK) {
    throw new ArchiveSecurityError(
      'ARCHIVE_SYMLINK_REJECTED',
      `Archive contains a disallowed symbolic link: ${entry.fileName}`,
    );
  }

  if (
    createdByUnix &&
    fileType !== 0 &&
    fileType !== UNIX_REGULAR_FILE &&
    fileType !== UNIX_DIRECTORY
  ) {
    throw new ArchiveSecurityError(
      'ARCHIVE_SPECIAL_FILE_REJECTED',
      `Archive contains a disallowed special file entry: ${entry.fileName}`,
    );
  }
}

function assertNotEncrypted(entry: yauzl.Entry): void {
  if ((entry.generalPurposeBitFlag & ENCRYPTED_BIT_FLAG) !== 0) {
    throw new ArchiveSecurityError(
      'ARCHIVE_ENCRYPTED_REJECTED',
      `Archive contains an encrypted entry: ${entry.fileName}`,
    );
  }
}

function assertCompressionRatio(
  uncompressedBytes: number,
  compressedBytes: number,
  maxRatio: number,
  entryName: string,
): void {
  if (uncompressedBytes < MIN_UNCOMPRESSED_BYTES_FOR_RATIO_CHECK) {
    return;
  }

  if (compressedBytes === 0) {
    throw new ArchiveSecurityError(
      'ARCHIVE_ZIP_BOMB_RATIO',
      `Archive entry has suspicious compression ratio (zero compressed size): ${entryName}`,
    );
  }

  const ratio = uncompressedBytes / compressedBytes;
  if (ratio > maxRatio) {
    throw new ArchiveSecurityError(
      'ARCHIVE_ZIP_BOMB_RATIO',
      `Archive entry exceeds maximum compression ratio (${ratio.toFixed(1)} > ${maxRatio}): ${entryName}`,
    );
  }
}

function openZip(zipPath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      zipPath,
      {
        lazyEntries: true,
        autoClose: false,
        validateEntrySizes: true,
        decodeStrings: true,
      },
      (err, zipFile) => {
        if (err || !zipFile) {
          reject(
            new ArchiveSecurityError(
              'ARCHIVE_INVALID',
              err ? `Invalid or corrupted ZIP archive: ${err.message}` : 'Failed to open ZIP.',
            ),
          );
          return;
        }
        resolve(zipFile);
      },
    );
  });
}

function openReadStream(
  zipFile: yauzl.ZipFile,
  entry: yauzl.Entry,
): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        reject(
          new ArchiveSecurityError(
            'ARCHIVE_READ_FAILED',
            err
              ? `Failed to read archive entry ${entry.fileName}: ${err.message}`
              : `Failed to read archive entry ${entry.fileName}.`,
          ),
        );
        return;
      }
      resolve(stream);
    });
  });
}

export async function removeDirectorySafely(dirPath: string): Promise<void> {
  try {
    await fsp.rm(dirPath, { recursive: true, force: true });
  } catch {
    // Cleanup failures should not mask the primary scan/extraction error.
  }
}

/**
 * Verifies that every parent component under destinationRoot is a real directory (not a symlink).
 */
async function ensureSafeParentDirectory(
  targetFilePath: string,
  destinationRoot: string,
): Promise<void> {
  const resolvedRoot = path.resolve(destinationRoot);
  const parentDir = path.dirname(targetFilePath);
  const relativeParent = path.relative(resolvedRoot, parentDir);

  if (relativeParent.startsWith('..') || path.isAbsolute(relativeParent)) {
    throw new ArchiveSecurityError(
      'ARCHIVE_ZIP_SLIP',
      'Resolved parent directory escapes extraction root.',
    );
  }

  let current = resolvedRoot;
  if (relativeParent.length > 0) {
    const parts = relativeParent.split(path.sep).filter(Boolean);
    for (const part of parts) {
      current = path.join(current, part);
      try {
        const stat = await fsp.lstat(current);
        if (stat.isSymbolicLink()) {
          throw new ArchiveSecurityError(
            'ARCHIVE_SYMLINK_REJECTED',
            'Encountered symbolic link while creating destination directory.',
          );
        }
        if (!stat.isDirectory()) {
          throw new ArchiveSecurityError(
            'ARCHIVE_INVALID_STRUCTURE',
            'Archive attempts to overwrite a file with a directory.',
          );
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          await fsp.mkdir(current, { mode: 0o700 });
        } else {
          throw err;
        }
      }
    }
  }
}

/**
 * Securely extracts a ZIP archive using streaming reads and strict security checks.
 * Cleans up the destination directory if any entry fails validation or limits are exceeded.
 */
export async function extractArchiveSecurely(
  zipPath: string,
  destinationDir: string,
  limits: ArchiveLimits,
): Promise<ExtractArchiveResult> {
  const resolvedDest = path.resolve(destinationDir);
  await fsp.mkdir(resolvedDest, { recursive: true, mode: 0o700 });

  let zipFile: yauzl.ZipFile | undefined;
  let entryCount = 0;
  let extractedFiles = 0;
  let totalExtractedBytes = 0;

  try {
    zipFile = await openZip(zipPath);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        reject(error);
      };

      const zf = zipFile!;

      zf.on('error', (err) => {
        fail(
          new ArchiveSecurityError(
            'ARCHIVE_CORRUPTED',
            `Archive error during extraction: ${err.message}`,
          ),
        );
      });

      zf.on('end', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      zf.on('entry', (entry: yauzl.Entry) => {
        void (async () => {
          entryCount += 1;
          if (entryCount > limits.maxEntries) {
            throw new ArchiveSecurityError(
              'ARCHIVE_TOO_MANY_ENTRIES',
              `Archive exceeds maximum allowed entry count (${limits.maxEntries}).`,
            );
          }

          assertNotEncrypted(entry);
          assertNotSpecialOrSymlink(entry);

          const normalizedName = entry.fileName.replace(/\\/g, '/');
          const resolvedTarget = validateArchiveEntryPath(entry.fileName, resolvedDest);

          // Directory entry
          if (normalizedName.endsWith('/')) {
            await ensureSafeParentDirectory(path.join(resolvedTarget, '.keep'), resolvedDest);
            zf.readEntry();
            return;
          }

          // Check declared sizes and ratio before opening the stream.
          if (entry.uncompressedSize > limits.maxFileSizeBytes) {
            throw new ArchiveSecurityError(
              'ARCHIVE_FILE_TOO_LARGE',
              `Archive entry exceeds max individual file size (${limits.maxFileSizeBytes} bytes): ${entry.fileName}`,
            );
          }

          assertCompressionRatio(
            entry.uncompressedSize,
            entry.compressedSize,
            limits.maxCompressionRatio,
            entry.fileName,
          );

          await ensureSafeParentDirectory(resolvedTarget, resolvedDest);

          const readStream = await openReadStream(zf, entry);
          let entryBytes = 0;

          // Enforce byte limits dynamically on actual decompressed bytes to defeat spoofed headers.
          const limitTransform = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
              entryBytes += chunk.length;
              totalExtractedBytes += chunk.length;

              if (entryBytes > limits.maxFileSizeBytes) {
                callback(
                  new ArchiveSecurityError(
                    'ARCHIVE_FILE_TOO_LARGE',
                    `Decompressed file exceeds max allowed size: ${entry.fileName}`,
                  ),
                );
                return;
              }

              if (totalExtractedBytes > limits.maxExtractedSizeBytes) {
                callback(
                  new ArchiveSecurityError(
                    'ARCHIVE_TOTAL_SIZE_EXCEEDED',
                    `Total extracted size exceeds limit (${limits.maxExtractedSizeBytes} bytes).`,
                  ),
                );
                return;
              }

              if (
                entryBytes >= MIN_UNCOMPRESSED_BYTES_FOR_RATIO_CHECK &&
                entry.compressedSize > 0 &&
                entryBytes / entry.compressedSize > limits.maxCompressionRatio
              ) {
                callback(
                  new ArchiveSecurityError(
                    'ARCHIVE_ZIP_BOMB_RATIO',
                    `Actual decompressed ratio exceeds maximum allowed (${limits.maxCompressionRatio}): ${entry.fileName}`,
                  ),
                );
                return;
              }

              callback(null, chunk);
            },
          });

          const writeStream = fs.createWriteStream(resolvedTarget, {
            flags: 'wx',
            mode: 0o600,
          });

          await pipeline(readStream, limitTransform, writeStream);

          extractedFiles += 1;
          zf.readEntry();
        })().catch(fail);
      });

      zf.readEntry();
    });

    return {
      extractedFiles,
      totalExtractedBytes,
      destinationDir: resolvedDest,
    };
  } catch (err) {
    await removeDirectorySafely(resolvedDest);
    throw err;
  } finally {
    if (zipFile) {
      try {
        zipFile.close();
      } catch {
        // Ignore close errors if already closed.
      }
    }
  }
}
