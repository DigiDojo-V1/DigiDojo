import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "src/components/ui/**",
    // The live voice-clone server's local Python env and Seed-VC checkout (gitignored).
    "voice-server/.venv/**",
    "voice-server/seed-vc/**",
    // voice-clone lab: Python venvs, private recordings and generated clips
    "scripts/voice-clone/.venvs/**",
    "scripts/voice-clone/recordings/**",
    "scripts/voice-clone/out/**",
  ]),
]);

export default eslintConfig;
