# Open the app on a phone

Browsers only allow microphone recording on a secure origin, so a phone has to load the app over HTTPS.
Tailscale Serve provides that on the tailnet, with a certificate for the Mac's tailnet name.

1. Start the app on the Mac with `pnpm convex:dev --start vite`.
2. Run `pnpm phone:serve` once. It adds a tailnet-only HTTPS entry on port 8443 that forwards to the dev server, and it persists across restarts until you turn it off.
3. On a phone signed in to the same tailnet, open `https://<your-machine>.<your-tailnet>.ts.net:8443`.

The page talks to Convex through the dev server's `/api` proxy on its own origin.
The phone never connects to port 3210, so no extra port needs to be reachable.

## Turn it off

Run `pnpm phone:off`, which runs `tailscale serve --https=8443 off`.
That removes only the 8443 entry.
Do not run `tailscale serve reset`, because it also removes every other Serve entry on the Mac.
Check the result with `tailscale serve status`.

## Run the automated phone tests

Run `pnpm e2e` to start Playwright's own frontend on port 5174 and a temporary anonymous local Convex deployment. The frontend starts only after Convex confirms the deployment has no `*_API_KEY` variables. The tests cover phone recording and uploads through the app origin. Use the steps above to check Tailnet HTTPS on a physical phone.
