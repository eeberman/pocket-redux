import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

// Saved articles are other people's HTML. DOMPurify cleans them in the reader;
// this policy is the second barrier: no foreign scripts, frames or form posts.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: blob:",
  "font-src 'self' data: blob:",
  "connect-src 'self' data: blob:" + (dev ? " ws:" : ""),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'none'",
].join("; ");

const config: NextConfig = {
  env: { NEXT_PUBLIC_VERSION: process.env.VERCEL_GIT_COMMIT_SHA ?? "" },
  serverExternalPackages: ["linkedom", "@mozilla/readability", "playwright-core", "@sparticuz/chromium"],
  // The packed browser is data, so the build does not see that the server needs it.
  outputFileTracingIncludes: { "/api/save": ["./node_modules/@sparticuz/chromium/bin/**", "./node_modules/playwright-core/browsers.json"] },
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};
export default config;
