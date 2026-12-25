import type { NextConfig } from 'next';

const apiUrl = (process.env.API_URL ?? 'http://localhost:3001').replace(
  /\/+$/,
  '',
);

const nextConfig: NextConfig = {
  transpilePackages: ['@one-inbox/shared'],
  experimental: {
    proxyTimeout: 120_000,
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${apiUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
