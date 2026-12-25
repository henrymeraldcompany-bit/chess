# GOZIE CHESS Cloudflare free ranked service

This Worker validates Firebase ID tokens with Google's public signing keys (issuer, audience, signature, expiry and verified email). Own-profile synchronization fetches the Firestore record using the Firebase user's token; no admin secrets are stored. A SQLite-backed Durable Object owns the unique mirror usernames, challenge records, legal moves, server clocks and Elo updates, atomically.

Connections use authenticated short-lived single-use WebSocket tickets. Only authorized player sockets receive their own challenges and games. Hibernating WebSockets broadcast changes without polling. An application-level free quota may temporarily limit service without incurring charges; do not upgrade without the project owner's permission.

The test-only path accepts only demo-gozie-chess Auth emulator tokens checked via the local emulator. TEST_MODE is not included in production wrangler.toml. Unit tests exercise the storage implementation. The CI browser integration tests use both Firebase emulators and Wrangler's local runtime.

Deployment: `npx wrangler deploy` then `VITE_RANKED_WORKER_URL=https://gozie-chess-ranked.gozielive.workers.dev npm run build` followed by Firebase Hosting deploy after verification. Account authentication is kept outside the repository.
