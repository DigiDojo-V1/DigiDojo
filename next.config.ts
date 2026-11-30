import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The voice-clone lab (recordings, pretrained clips, LoRA weights, venvs) is private and local:
  // never trace any of it into a server bundle, even though /api/voice-clone/pretrained reads
  // from it at run time.
  outputFileTracingExcludes: { "*": ["scripts/voice-clone/**"] },
  // Cache Components is off: every page is static data, and without it
  // `dynamicParams = false` makes unknown dojo/scenario ids return a real 404.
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
