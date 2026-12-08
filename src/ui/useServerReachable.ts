import { useEffect, useState } from "react";
import type { ProjectRepository } from "./data/repository.ts";

/** How long the connection must stay down before the UI says so; startup and brief blips stay quiet. */
const GRACE_MS = 1000;

/** False once the server has been unreachable for GRACE_MS; true again the moment it returns. */
export function useServerReachable(repo: ProjectRepository): boolean {
  const [reachable, setReachable] = useState(true);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = repo.onReachability((connected) => {
      if (connected) {
        clearTimeout(timer);
        timer = undefined;
        setReachable(true);
      } else if (timer === undefined) {
        // Connection state changes repeatedly while retrying; only the first loss starts the grace period.
        timer = setTimeout(() => setReachable(false), GRACE_MS);
      }
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [repo]);
  return reachable;
}
