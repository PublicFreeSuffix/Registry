import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 is a native addon — never bundle it into server chunks
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
