import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

// The website editor in Management shows the preview page in a frame; nothing else may frame this site.
const manage = process.env.NEXT_PUBLIC_MANAGEMENT_URL || 'http://localhost:3001';

const securityHeaders = (frames) => [
  { key: 'Content-Security-Policy', value: `frame-ancestors ${frames}; object-src 'none'; base-uri 'self'` },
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
  transpilePackages: ['@yogaos/ui', '@yogaos/contracts', '@yogaos/api-client'],
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders("'none'") },
      { source: '/website-preview', headers: securityHeaders(manage) },
    ];
  },
  // Nobody signs up on the academy site: visitors send an enquiry, and the studio gives a
  // login to those who join as students. Old sign-up links go to the home page.
  async redirects() {
    return [
      { source: '/register', destination: '/', permanent: false },
      { source: '/register/:path*', destination: '/', permanent: false },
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
