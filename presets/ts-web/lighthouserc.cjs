function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  try {
    return require("@playwright/test").chromium.executablePath();
  } catch {
    return undefined;
  }
}

module.exports = {
  ci: {
    collect: { {{LHCI_COLLECT}}, numberOfRuns: 3, chromePath: chromePath() },
    assert: {
      assertions: {
        "categories:accessibility": ["error", { minScore: 0.9 }],
        "categories:best-practices": ["warn", { minScore: 0.9 }],
        "categories:performance": ["warn", { minScore: 0.8 }],
        "categories:seo": ["warn", { minScore: 0.9 }],
      },
    },
    upload: { target: "filesystem", outputDir: ".lighthouseci" },
  },
};
