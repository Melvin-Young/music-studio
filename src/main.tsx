import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import { createConvexRepository } from "./ui/data/convexRepository.ts";
import "./ui/styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("#root element missing from index.html");
}

const repo = createConvexRepository(location.origin);

createRoot(root).render(
  <StrictMode>
    <App repo={repo} />
  </StrictMode>,
);
