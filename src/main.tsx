import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import { createConvexRepository } from "./ui/data/convexRepository.ts";
import "./ui/styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("#root element missing from index.html");
}

const deploymentUrl: unknown = import.meta.env.VITE_CONVEX_URL;
if (typeof deploymentUrl !== "string") {
  throw new Error("VITE_CONVEX_URL is not set; start the app with `pnpm convex:dev --start vite`");
}

const repo = createConvexRepository(deploymentUrl, location.hostname);

createRoot(root).render(
  <StrictMode>
    <App repo={repo} />
  </StrictMode>,
);
