/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@yogaos/ui', '@yogaos/contracts', '@yogaos/api-client', '@yogaos/timeline-engine'],
  reactStrictMode: true,
  webpack: (config, { dev }) => {
    if (dev) {
      config.cache = { type: 'memory' };
    }
    return config;
  },
};

export default nextConfig;
