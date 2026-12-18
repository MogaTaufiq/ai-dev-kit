import kit from "./eslint.kit.mjs";

export default [
  { ignores: ["dist/", "out/", ".next/", "build/", "coverage/", "playwright-report/", "test-results/"] },
  ...kit,
];
