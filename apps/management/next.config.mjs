import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/** @type {(phase: string) => import('next').NextConfig} */
const nextConfig = (phase) => ({
  // `next dev` and `next build` must not share an output folder: a build (also triggered by
  // `turbo test`, which depends on build) overwrites the running dev server's chunks, which
  // breaks hydration and drops all CSS. Keep the dev server's output separate.
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
  transpilePackages: ['@yogaos/ui', '@yogaos/contracts', '@yogaos/api-client', '@yogaos/timeline-engine'],
  reactStrictMode: true,
  webpack: (config, { dev }) => {
    if (dev) {
      config.cache = { type: 'memory' };
    }
    return config;
  },
});

export default nextConfig;
