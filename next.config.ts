import type { NextConfig } from "next";

// Cache Components is off on purpose: every page and API here shows live run state.
const nextConfig: NextConfig = {
  // PGlite loads its WASM from node_modules at runtime; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  // Migrations are read from disk by the in-memory fallback database.
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // SPEC §15: CORS * on /api/* so browser-based graders can call us.
  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET,POST,OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "*" },
        ],
      },
    ];
  },
};

export default nextConfig;
