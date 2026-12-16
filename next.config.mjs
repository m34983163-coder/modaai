/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  serverExternalPackages: ['pdf-parse', 'mammoth'],
  async headers() {
    const noStore = [{ key: 'Cache-Control', value: 'no-store, max-age=0, must-revalidate' }];
    return [
      { source: '/', headers: noStore },
      { source: '/index.html', headers: noStore },
      { source: '/api/:path*', headers: noStore },
    ];
  },
};
export default nextConfig;
