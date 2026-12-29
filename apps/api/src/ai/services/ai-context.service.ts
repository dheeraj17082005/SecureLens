import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import yauzl from 'yauzl';
import { validateArchiveEntryPath } from '../../services/archive.service';
import type { ExtractedSourceContext, FindingContextInput } from '../types/ai.types';
import { isSecretFindingMetadata, redactSecrets } from './secret-redaction.service';

export interface ContextExtractionOptions {
  extractRootDir?: string;
  archivePath?: string;
  linesBefore: number;
  linesAfter: number;
  maxContextChars: number;
  maxSourceFileBytes?: number;
}

const DEFAULT_MAX_SOURCE_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'typescript',
  '.json': 'json',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.py': 'python',
  '.env': 'dotenv',
  '.sh': 'bash',
  '.sql': 'sql',
  '.html': 'html',
  '.css': 'css',
};

function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return EXTENSION_LANGUAGE_MAP[ext] ?? 'text';
}

function normalizeRelativeFindingPath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (
    !normalized ||
    normalized.includes('\0') ||
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.startsWith('//')
  ) {
    throw new Error('Invalid finding file path: absolute paths and null bytes are rejected.');
  }

  const parts = normalized.split('/');
  if (parts.some((p) => p === '..')) {
    throw new Error('Invalid finding file path: directory traversal is rejected.');
  }

  return normalized;
}

/**
 * Safely reads a single file from the scan's extracted directory,
 * enforcing path containment and rejecting symbolic links.
 */
async function readFromExtractedDir(
  extractRootDir: string,
  safeRelativePath: string,
  maxBytes: number,
): Promise<string | null> {
  const resolvedRoot = path.resolve(extractRootDir);
  let targetPath: string;
  try {
    targetPath = validateArchiveEntryPath(safeRelativePath, resolvedRoot);
  } catch {
    throw new Error('Finding file path escapes the controlled scan extraction directory.');
  }

  try {
    const stat = await fsp.lstat(targetPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error('Refusing to read symbolic link or non-regular file for AI context.');
    }
    if (stat.size > maxBytes) {
      return null;
    }
    return await fsp.readFile(targetPath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

/**
 * Safely extracts and reads ONLY the requested file entry from the scan's stored ZIP archive
 * in read-only mode when the extracted workspace directory has already been cleaned up.
 */
async function readSingleFileFromArchive(
  archivePath: string,
  safeRelativePath: string,
  maxBytes: number,
): Promise<string | null> {
  if (!fs.existsSync(archivePath)) {
    return null;
  }

  return new Promise<string | null>((resolve, reject) => {
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    yauzl.open(
      archivePath,
      { lazyEntries: true, autoClose: true, decodeStrings: true },
      (err, zf) => {
        if (err || !zf) {
          finish(null);
          return;
        }

        zf.on('error', (zipErr) => fail(zipErr));
        zf.on('end', () => finish(null));

        zf.on('entry', (entry: yauzl.Entry) => {
          const entryName = entry.fileName.replace(/\\/g, '/').replace(/^\.\//, '');
          if (entryName !== safeRelativePath) {
            zf.readEntry();
            return;
          }

          // Reject encrypted entries and symlinks.
          const unixMode = (entry.externalFileAttributes >>> 16) & 0xffff;
          if ((entry.generalPurposeBitFlag & 0x1) !== 0 || (unixMode & 0o170000) === 0o120000) {
            zf.close();
            fail(new Error('Refusing to read encrypted or symlink entry from archive.'));
            return;
          }

          if (entry.uncompressedSize > maxBytes) {
            zf.close();
            finish(null);
            return;
          }

          zf.openReadStream(entry, (streamErr, stream) => {
            if (streamErr || !stream) {
              zf.close();
              finish(null);
              return;
            }

            const chunks: Buffer[] = [];
            let bytesRead = 0;

            stream.on('data', (chunk: Buffer) => {
              bytesRead += chunk.length;
              if (bytesRead > maxBytes) {
                stream.destroy();
                zf.close();
                finish(null);
                return;
              }
              chunks.push(chunk);
            });

            stream.on('error', (readErr) => {
              zf.close();
              fail(readErr);
            });

            stream.on('end', () => {
              zf.close();
              finish(Buffer.concat(chunks).toString('utf8'));
            });
          });
        });

        zf.readEntry();
      },
    );
  });
}

function formatNumberedLines(lines: string[], startLineOneBased: number): string {
  return lines.map((line, idx) => `${startLineOneBased + idx} | ${line}`).join('\n');
}

function truncateToLimit(text: string, maxChars: number): { value: string; truncated: boolean } {
  if (text.length <= maxChars) {
    return { value: text, truncated: false };
  }
  return {
    value: `${text.slice(0, maxChars)}\n... [TRUNCATED]`,
    truncated: true,
  };
}

/**
 * Extracts bounded, line-numbered, secret-redacted source context for a single finding.
 * Never sends the whole project and never modifies any uploaded or extracted file.
 */
export async function extractFindingSourceContext(
  finding: FindingContextInput,
  options: ContextExtractionOptions,
): Promise<ExtractedSourceContext> {
  const safeRelativePath = normalizeRelativeFindingPath(finding.filePath);
  const language = detectLanguage(safeRelativePath);
  const maxSourceBytes = options.maxSourceFileBytes ?? DEFAULT_MAX_SOURCE_FILE_BYTES;
  const secretRule = isSecretFindingMetadata(finding.ruleId, finding.metadata);

  let rawContent: string | null = null;
  if (options.extractRootDir) {
    rawContent = await readFromExtractedDir(
      options.extractRootDir,
      safeRelativePath,
      maxSourceBytes,
    );
  }
  if (rawContent === null && options.archivePath) {
    rawContent = await readSingleFileFromArchive(
      options.archivePath,
      safeRelativePath,
      maxSourceBytes,
    );
  }

  // Fallback when source file is unavailable (still redact any stored Semgrep snippet).
  if (rawContent === null) {
    let redactedFallbackSnippet: string | null = null;
    let totalRedactions = 0;

    if (finding.codeSnippet) {
      const redacted = redactSecrets(finding.codeSnippet, { isSecretFinding: secretRule });
      redactedFallbackSnippet = truncateToLimit(
        redacted.redactedText,
        options.maxContextChars,
      ).value;
      totalRedactions += redacted.redactionCount;
    }

    return {
      finding,
      sourceAvailable: false,
      sourceReason: 'Source file could not be retrieved from the scan workspace or archive.',
      language,
      flaggedSnippet: redactedFallbackSnippet,
      surroundingSnippet: null,
      contextStartLine: null,
      contextEndLine: null,
      secretsRedactedCount: totalRedactions,
      truncated: false,
    };
  }

  const allLines = rawContent.split(/\r?\n/);
  if (allLines.length === 0) {
    return {
      finding,
      sourceAvailable: false,
      sourceReason: 'Source file is empty.',
      language,
      flaggedSnippet: null,
      surroundingSnippet: null,
      contextStartLine: null,
      contextEndLine: null,
      secretsRedactedCount: 0,
      truncated: false,
    };
  }

  const startLine = Math.min(Math.max(1, finding.lineNumber), allLines.length);
  const rawEndLine = finding.endLine && finding.endLine >= startLine ? finding.endLine : startLine;
  const endLine = Math.min(rawEndLine, allLines.length);

  const contextStart = Math.max(1, startLine - options.linesBefore);
  const contextEnd = Math.min(allLines.length, endLine + options.linesAfter);

  const rawFlagged = allLines.slice(startLine - 1, endLine).join('\n');
  const rawSurrounding = formatNumberedLines(
    allLines.slice(contextStart - 1, contextEnd),
    contextStart,
  );

  const redactedFlagged = redactSecrets(rawFlagged, { isSecretFinding: secretRule });
  const redactedSurrounding = redactSecrets(rawSurrounding, { isSecretFinding: secretRule });

  const truncatedFlagged = truncateToLimit(
    redactedFlagged.redactedText,
    Math.floor(options.maxContextChars / 2),
  );
  const truncatedSurrounding = truncateToLimit(
    redactedSurrounding.redactedText,
    options.maxContextChars,
  );

  return {
    finding,
    sourceAvailable: true,
    language,
    flaggedSnippet: truncatedFlagged.value,
    surroundingSnippet: truncatedSurrounding.value,
    contextStartLine: contextStart,
    contextEndLine: contextEnd,
    secretsRedactedCount: redactedFlagged.redactionCount + redactedSurrounding.redactionCount,
    truncated: truncatedFlagged.truncated || truncatedSurrounding.truncated,
  };
}
