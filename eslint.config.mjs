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
    // other sessions' git worktrees (gitignored); each lints itself
    ".claude/worktrees/**",
    // voice-clone lab: Python venvs, private recordings and generated clips
    "scripts/voice-clone/.venvs/**",
    "scripts/voice-clone/recordings/**",
    "scripts/voice-clone/out/**",
    "scripts/voice-clone/pretrained/**",
    "scripts/voice-clone/.vendor/**",
  ]),
]);

export default eslintConfig;
