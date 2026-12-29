import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FindingSeverity, FindingStatus } from '@prisma/client';
import type { FindingDTO, PaginationMeta, ScanAcceptedDTO, ScanDTO } from '@securelens/shared';
import { env } from '../config';
import { enqueueScanJob } from '../queues/scan.queue';
import {
  createScan,
  findFindingsByScan,
  findProjectById,
  findScanById,
  markScanFailed,
} from '../repositories';
import { BadRequestError, NotFoundError, UnsupportedMediaTypeError } from '../utils';
import { hasZipMagicBytes } from './archive.service';

export interface InitiateScanInput {
  userId?: string;
  projectId: string;
  uploadedFilePath: string;
  archiveKey: string;
  archiveSize: number;
}

export interface ScanFindingsResponse {
  items: FindingDTO[];
  pagination: PaginationMeta;
}

async function safeUnlink(filePath: string): Promise<void> {
  try {
    await fsp.unlink(filePath);
  } catch {
    // Ignore cleanup errors for already-removed files.
  }
}

export async function initiateScan(input: InitiateScanInput): Promise<ScanAcceptedDTO> {
  const project = await findProjectById(input.projectId, input.userId);
  if (!project) {
    await safeUnlink(input.uploadedFilePath);
    throw new NotFoundError(`Project not found: ${input.projectId}`);
  }

  if (input.archiveSize <= 0) {
    await safeUnlink(input.uploadedFilePath);
    throw new BadRequestError('Uploaded ZIP archive is empty.');
  }

  const isZip = await hasZipMagicBytes(input.uploadedFilePath);
  if (!isZip) {
    await safeUnlink(input.uploadedFilePath);
    throw new UnsupportedMediaTypeError('Uploaded file is not a valid ZIP archive.');
  }

  const scan = await createScan({
    projectId: input.projectId,
    archiveKey: input.archiveKey,
    archiveSize: input.archiveSize,
  });

  if (env.JOB_EXECUTION_MODE === 'inline') {
    // Free-tier mode (no Redis/separate worker): return 202 immediately and run the
    // existing worker processor asynchronously in-process under Semgrep's concurrency limiter.
    const scanId = scan.id;
    const archiveKey = input.archiveKey;
    setImmediate(() => {
      void import('../workers/scan.worker')
        .then(({ processScanJob }) => processScanJob({ scanId, archiveKey }))
        .catch((err) => {
          console.error(`[SecureLens Inline Scan] Scan ${scanId} failed:`, err);
        });
    });

    return {
      scanId: scan.id,
      projectId: scan.projectId,
      status: scan.status,
      createdAt: scan.createdAt.toISOString(),
    };
  }

  try {
    await enqueueScanJob({
      scanId: scan.id,
      archiveKey: input.archiveKey,
    });
  } catch (enqueueError) {
    // Log internal queue error server-side; never persist raw Redis/host details to DB.
    console.error(`[SecureLens API] Failed to enqueue scan ${scan.id}:`, enqueueError);
    // Keep failure state visible and clean up the orphan archive so disk does not leak.
    await markScanFailed(
      scan.id,
      'Scanning queue is temporarily unavailable. Please try again.',
    ).catch(() => undefined);
    await safeUnlink(input.uploadedFilePath);
    throw enqueueError;
  }

  return {
    scanId: scan.id,
    projectId: scan.projectId,
    status: scan.status,
    createdAt: scan.createdAt.toISOString(),
  };
}

export async function getScanById(scanId: string, userId?: string): Promise<ScanDTO> {
  const scan = await findScanById(scanId, userId);
  if (!scan) {
    throw new NotFoundError(`Scan not found: ${scanId}`);
  }

  return {
    id: scan.id,
    projectId: scan.projectId,
    status: scan.status,
    totalFindings: scan.totalFindings,
    createdAt: scan.createdAt.toISOString(),
    startedAt: scan.startedAt ? scan.startedAt.toISOString() : null,
    completedAt: scan.completedAt ? scan.completedAt.toISOString() : null,
    errorMessage: scan.errorMessage,
  };
}

export async function getScanFindings(params: {
  userId?: string;
  scanId: string;
  page: number;
  limit: number;
  severity?: FindingSeverity;
  status?: FindingStatus;
  filePath?: string;
}): Promise<ScanFindingsResponse> {
  const scan = await findScanById(params.scanId, params.userId);
  if (!scan) {
    throw new NotFoundError(`Scan not found: ${params.scanId}`);
  }

  const { items, total } = await findFindingsByScan(params);
  const totalPages = total === 0 ? 0 : Math.ceil(total / params.limit);

  return {
    items: items.map((finding) => ({
      id: finding.id,
      scanId: finding.scanId,
      ruleId: finding.ruleId,
      title: finding.title,
      severity: finding.severity,
      filePath: finding.filePath,
      lineNumber: finding.lineNumber,
      endLine: finding.endLine,
      column: finding.column,
      endColumn: finding.endColumn,
      description: finding.description,
      codeSnippet: finding.codeSnippet,
      cwe: finding.cwe,
      owasp: finding.owasp,
      confidence: finding.confidence,
      metadata:
        finding.metadata && typeof finding.metadata === 'object' && !Array.isArray(finding.metadata)
          ? (finding.metadata as Record<string, unknown>)
          : null,
      status: finding.status,
      createdAt: finding.createdAt.toISOString(),
      updatedAt: finding.updatedAt.toISOString(),
    })),
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages,
    },
  };
}

export function resolveArchivePath(archiveKey: string): string {
  const uploadsRoot = path.resolve(env.UPLOAD_DIR);
  const safeName = path.basename(archiveKey);
  const resolved = path.resolve(uploadsRoot, safeName);
  if (!resolved.startsWith(`${uploadsRoot}${path.sep}`)) {
    throw new BadRequestError('Invalid archive reference.');
  }
  return resolved;
}
