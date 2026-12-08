import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5173) {
  throw new Error("A dedicated Playwright port is required.");
}

const convexCli = "node_modules/convex/bin/main.js";

async function startFrontend() {
  const list = spawnSync(process.execPath, [convexCli, "env", "list", "--names-only"], {
    encoding: "utf8",
    timeout: 15_000,
  });
  if (list.status !== 0) {
    throw new Error("E2E stopped because Convex environment names could not be verified.");
  }
  const names = list.stdout.trim().split(/\s+/).filter(Boolean);
  if (names.some((name) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))) {
    throw new Error("E2E stopped because Convex returned unexpected environment-list output.");
  }
  const keys = names.filter((name) => /_API_KEY$/i.test(name));
  if (keys.length > 0) {
    throw new Error(`E2E stopped because Convex has API keys configured (${keys.join(", ")}).`);
  }
  console.log("E2E verified that the anonymous Convex deployment has no *_API_KEY variables.");
  const { createServer } = await import("vite");
  const vite = await createServer({
    cacheDir: ".vite",
    server: { host: "127.0.0.1", port, strictPort: true },
  });
  await vite.listen();
  vite.printUrls();
  console.log("E2E frontend ready.");
}

async function startIsolatedProject() {
  const project = await mkdtemp(join(tmpdir(), "dartfish-e2e-"));
  try {
    // Convex selects an anonymous local deployment in a clean, noninteractive project.
    // Vite and the env check both use the selection Convex writes in this directory.
    for (const path of [
      "convex",
      "src",
      "public",
      "index.html",
      "package.json",
      "vite.config.ts",
    ]) {
      await cp(path, join(project, path), {
        recursive: true,
        filter: (source) => !basename(source).startsWith(".env"),
      });
    }
    await symlink(resolve("node_modules"), join(project, "node_modules"), "junction");
    await mkdir(join(project, "e2e"));
    await cp("e2e/server.ts", join(project, "e2e/server.ts"));
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !/^(CONVEX_|VITE_)|_API_KEY$/i.test(name)),
    );
    const backend = spawn(
      process.execPath,
      [convexCli, "dev", "--once", "--start", `node e2e/server.ts ${port} --frontend`],
      { cwd: project, env, stdio: ["ignore", "inherit", "inherit"] },
    );
    // Playwright signals the process group. Give Convex time to stop its backend before cleanup.
    const waitForBackend = () => {};
    process.on("SIGINT", waitForBackend);
    try {
      const [code] = await once(backend, "close");
      return code ?? 0;
    } finally {
      process.off("SIGINT", waitForBackend);
    }
  } finally {
    await rm(project, { recursive: true, force: true });
  }
}

if (process.argv[3] === "--frontend") {
  await startFrontend();
} else {
  process.exitCode = await startIsolatedProject();
}
