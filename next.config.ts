import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Database drivers and the spreadsheet parser use Node APIs / WASM assets,
  // so they are loaded with native require instead of being bundled.
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "exceljs"],
  experimental: {
    // The on-disk dev cache served stale CSS and routes after files were added; a cold start is fast enough.
    turbopackFileSystemCacheForDev: false,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
