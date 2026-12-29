import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { env } from '../config';
import { findProjectById } from '../repositories';
import {
  BadRequestError,
  NotFoundError,
  PayloadTooLargeError,
  UnsupportedMediaTypeError,
  asyncHandler,
} from '../utils';
import { uuidParamSchema } from '../validators/scan.validators';
import { getAuthenticatedUserId } from './auth.middleware';

const ALLOWED_MIME_TYPES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
  'multipart/x-zip',
]);

function ensureUploadsDir(): string {
  const uploadsRoot = path.resolve(env.UPLOAD_DIR);
  fs.mkdirSync(uploadsRoot, { recursive: true, mode: 0o700 });
  return uploadsRoot;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      cb(null, ensureUploadsDir());
    } catch (err) {
      cb(err as Error, '');
    }
  },
  filename: (_req, _file, cb) => {
    // Always generate a server-side UUID filename; never trust the client filename.
    const serverFileName = `${crypto.randomUUID()}.zip`;
    cb(null, serverFileName);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: env.MAX_UPLOAD_SIZE_BYTES,
    files: 1,
    fields: 10,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = file.mimetype.toLowerCase();

    if (ext !== '.zip') {
      cb(new UnsupportedMediaTypeError('Only .zip archive files are accepted.'));
      return;
    }

    if (!ALLOWED_MIME_TYPES.has(mime)) {
      cb(
        new UnsupportedMediaTypeError(
          `Unsupported MIME type (${file.mimetype}). Expected a ZIP archive.`,
        ),
      );
      return;
    }

    cb(null, true);
  },
});

const singleZipUpload = upload.single('file') as unknown as RequestHandler;

/**
 * Validates the :id UUID and ensures the target project exists BEFORE Multer
 * accepts or writes any uploaded ZIP archive to disk.
 */
export const validateProjectForScanUpload: RequestHandler = asyncHandler(
  async (req, _res, next) => {
    const userId = getAuthenticatedUserId(req);
    const { id: projectId } = uuidParamSchema.parse(req.params);
    const project = await findProjectById(projectId, userId);
    if (!project) {
      throw new NotFoundError(`Project not found: ${projectId}`);
    }
    next();
  },
);

export const uploadZipArchive: RequestHandler = (req, res, next) => {
  singleZipUpload(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new PayloadTooLargeError(
            `ZIP upload exceeds maximum allowed size (${env.MAX_UPLOAD_SIZE_BYTES} bytes).`,
          ),
        );
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        next(new BadRequestError('Upload exactly one ZIP archive in the "file" field.'));
        return;
      }
      next(new BadRequestError(`Upload error: ${err.message}`));
      return;
    }

    next(err);
  });
};
