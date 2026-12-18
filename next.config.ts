import type { NextConfig } from "next";

// Every page is static, so the site deploys as plain files with no server code.
// Security and cache headers live in public/_headers, which Cloudflare applies.
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
};

export default nextConfig;
