import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import { createMemoryRepository, indexedDbStore } from "./ui/data/memoryRepository.ts";
import "./ui/styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("#root element missing from index.html");
}

const repo = createMemoryRepository(indexedDbStore("dartfish"));

createRoot(root).render(
  <StrictMode>
    <App repo={repo} />
  </StrictMode>,
);
