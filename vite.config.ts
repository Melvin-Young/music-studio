import { appendFile, mkdir } from "node:fs/promises";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

/** Dev-only sink for the /taste comparison page: appends each submitted reaction to .audit/taste.jsonl. */
function tasteLog(): Plugin {
  return {
    name: "taste-log",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__taste", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = "";
        req.on("data", (chunk: Buffer) => (body += chunk));
        req.on("end", async () => {
          try {
            const line = JSON.stringify(JSON.parse(body));
            await mkdir(".audit", { recursive: true });
            await appendFile(".audit/taste.jsonl", `${line}\n`);
            res.statusCode = 204;
          } catch {
            res.statusCode = 400;
          }
          res.end();
        });
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const backend = loadEnv(mode, process.cwd(), "VITE_").VITE_CONVEX_URL;
  if (command === "serve" && backend === undefined) {
    throw new Error(
      "VITE_CONVEX_URL is not set; start the app with `pnpm convex:dev --start vite`",
    );
  }
  return {
    plugins: [react(), tasteLog()],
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
