import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const testUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'securelens-uploads-vitest-'));

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    testTimeout: 30_000,
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/**/*.integration.test.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/securelens_test?schema=public',
      FRONTEND_URL: 'http://localhost:3000',
      MAX_UPLOAD_SIZE_BYTES: '2048',
      REDIS_URL: 'redis://127.0.0.1:6379',
      UPLOAD_DIR: testUploadDir,
    },
  },
});
