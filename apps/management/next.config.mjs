import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

const securityHeaders = (frames) => [
  { key: 'Content-Security-Policy', value: `frame-ancestors ${frames}; object-src 'none'; base-uri 'self'; form-action 'self'` },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=(self), usb=()' },
];

/** @type {(phase: string) => import('next').NextConfig} */
const nextConfig = (phase) => ({
  // `next dev` and `next build` must not share an output folder: a build (also triggered by
  // `turbo test`, which depends on build) overwrites the running dev server's chunks, which
  // breaks hydration and drops all CSS. Keep the dev server's output separate.
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
  transpilePackages: ['@yogaos/ui', '@yogaos/contracts', '@yogaos/api-client', '@yogaos/timeline-engine'],
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders("'none'") },
    ];
  },
  webpack: (config, { dev }) => {
    if (dev) {
      config.cache = { type: 'memory' };
    }
    return config;
  },
});

export default nextConfig;
