import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import { defineConfig } from 'vitest/config';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const testUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'securelens-int-uploads-'));

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    testTimeout: 60_000,
    include: ['tests/**/*.integration.test.ts'],
    env: {
      NODE_ENV: 'test',
      UPLOAD_DIR: testUploadDir,
      ...(process.env.DATABASE_URL ? { DATABASE_URL: process.env.DATABASE_URL } : {}),
      ...(process.env.SESSION_SECRET ? { SESSION_SECRET: process.env.SESSION_SECRET } : {}),
      ...(process.env.FRONTEND_URL ? { FRONTEND_URL: process.env.FRONTEND_URL } : {}),
      ...(process.env.REDIS_URL ? { REDIS_URL: process.env.REDIS_URL } : {}),
    },
  },
});
