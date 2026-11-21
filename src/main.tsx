import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";

const convexUrl = import.meta.env.VITE_CONVEX_URL;
if (typeof convexUrl !== "string" || convexUrl === "") {
  throw new Error("VITE_CONVEX_URL is not set; run `pnpm convex:once` to write .env.local");
}

const root = document.getElementById("root");
if (root === null) {
  throw new Error("#root element missing from index.html");
}

const convex = new ConvexReactClient(convexUrl);

createRoot(root).render(
  <StrictMode>
    <ConvexProvider client={convex}>
      <App />
    </ConvexProvider>
  </StrictMode>,
);
