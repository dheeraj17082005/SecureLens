import type { NextConfig } from 'next';

function resolveApiOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!raw) {
    return 'http://localhost:4000';
  }
  // Same-origin relative path (e.g. "/api" behind Caddy) is covered by 'self'.
  if (raw.startsWith('/')) {
    return null;
  }
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

const isProduction = process.env.NODE_ENV === 'production';
const apiOrigin = resolveApiOrigin();
const connectSrc = isProduction
  ? apiOrigin
    ? `connect-src 'self' ${apiOrigin}`
    : "connect-src 'self'"
  : apiOrigin
    ? `connect-src 'self' ${apiOrigin} ws: wss:`
    : "connect-src 'self' ws: wss:";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  isProduction
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  connectSrc,
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  },
  ...(isProduction
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
    : []),
];

const backendInternalUrl = process.env.BACKEND_INTERNAL_URL?.trim().replace(/\/+$/, '');

const nextConfig: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  transpilePackages: ['@securelens/shared'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
  // Optional same-origin reverse proxy for split deployments (e.g. Render Free)
  // so HttpOnly SameSite=Lax cookies and CSRF Origin checks stay first-party.
  ...(backendInternalUrl
    ? {
        async rewrites() {
          return [
            {
              source: '/api/:path*',
              destination: `${backendInternalUrl}/api/:path*`,
            },
            {
              source: '/health',
              destination: `${backendInternalUrl}/health`,
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
