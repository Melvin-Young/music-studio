import { useConvexConnectionState } from "convex/react";

export function App() {
  const { isWebSocketConnected } = useConvexConnectionState();
  return (
    <main>
      <h1>Creativity Biome</h1>
      <p role="status">{isWebSocketConnected ? "Connected" : "Connecting…"}</p>
    </main>
  );
}
