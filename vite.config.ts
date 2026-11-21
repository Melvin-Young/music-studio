import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => {
  const backend = loadEnv(mode, process.cwd(), "VITE_").VITE_CONVEX_URL;
  if (command === "serve" && backend === undefined) {
    throw new Error(
      "VITE_CONVEX_URL is not set; start the app with `pnpm convex:dev --start vite`",
    );
  }
  return {
    plugins: [react()],
    server: {
      host: true,
      port: 5173,
      strictPort: true,
      allowedHosts: [".ts.net"],
      // The page reaches Convex on its own origin, so a phone loading it over HTTPS from the
      // tailnet never makes a mixed-content or cross-host request.
      proxy: backend === undefined ? undefined : { "/api": { target: backend, ws: true } },
    },
  };
});
