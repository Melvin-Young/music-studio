import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Node is the default environment; UI tests opt into jsdom with a
// `// @vitest-environment jsdom` docblock. convex-test needs edge-runtime,
// so Convex function tests live under convex/ and get it via the project below.
export default defineConfig({
  plugins: [react()],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "app",
          environment: "node",
          include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "convex",
          environment: "edge-runtime",
          include: ["convex/**/*.test.ts"],
          server: { deps: { inline: ["convex-test"] } },
        },
      },
    ],
  },
});
