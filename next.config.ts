import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  allowedDevOrigins: ["192.168.0.185"],
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
