import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/** @type {(phase: string) => import('next').NextConfig} */
const nextConfig = (phase) => ({
  // `next dev` and `next build` must not share an output folder: a build (also triggered by
  // `turbo test`, which depends on build) overwrites the running dev server's chunks, which
  // breaks hydration and drops all CSS. Keep the dev server's output separate.
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
  transpilePackages: ['@yogaos/ui', '@yogaos/contracts', '@yogaos/api-client'],
  reactStrictMode: true,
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
