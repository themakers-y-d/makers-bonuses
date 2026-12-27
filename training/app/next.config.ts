import type { NextConfig } from "next";

// A private app for one owner. The CSP allows no third party but Supabase and
// the YouTube player of the exercise videos.

// Technique clips play straight from the project's private bucket, through
// signed links: only its own origin, and any Supabase project if the public URL
// is missing or malformed at build time.
function storageOrigin(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "https://*.supabase.co";
  }
}

// React needs eval in development only.
const devEval = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${devEval}`,
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "img-src 'self' data: blob:",
      // blob: = a clip that was just filmed, shown before it is uploaded.
      `media-src 'self' blob: ${storageOrigin()}`,
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      // Exercise videos play inside the app, from YouTube's privacy enhanced
      // host only. The src is rebuilt from a checked 11 character video id
      // (youtubeEmbedUrl in lib/training), never from a string in the plan.
      "frame-src https://www.youtube-nocookie.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  experimental: {
    staleTimes: {
      dynamic: 30,
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
