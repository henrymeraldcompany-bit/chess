# GOZIE CHESS
An installable mobile-first chess PWA by Gozie. A responsive green/cream board, original branding, legal move validation and 60 increasing computer difficulty levels (100–6,000 GOZIE bot difficulty points). Those points are not independently calibrated human Elo. Online human ratings are separate: accounts display 0 (unrated) until their first completed ranked match. The server uses an 800 provisional Elo baseline for the first result, then updates the earned rating after each match. Verified signed-in online computer games (including the Cup) now earn a separate server-authoritative computer Elo. Both start at 0 until a completed game. Guest/offline practice and local two-player games remain unrated.

## Development
Run npm ci, npm test, npm run build, and npm run preview.
The production build contains local Stockfish WASM, chess.js, installable icons and a versioned service worker. The first visit requires connectivity; after caching, practice games work offline. Online authentication and matches require connectivity.

## Firebase
Project gozie-chess. Email/password and Google providers are configured. The web configuration is a public Firebase client identifier, not a server secret. No credentials, tokens or service-account keys belong in this repo.

- Enable Standard Firestore in an appropriate region, starting in locked mode.
- Deploy firestore.rules before signup. They reserve a canonical handle transactionally alongside a profile, allow participant-only game reads, and forbid browser writes to ranked games, challenges and ratings.
- Deploy functions/ (Node 22) for challenge creation/acceptance, validated moves and clocks, resignation, timeout and exactly-once rating updates. Blaze billing is required for production Functions. The default build explicitly disables ranked play and explains why. Only rebuild with VITE_RANKED_ENABLED=true after the secure Functions deployment is verified.
- Deploy dist/ to Firebase Hosting.

Commands: npm ci --prefix functions; firebase login; firebase deploy --only firestore:rules,hosting. After the project owner approves billing and enables Blaze: firebase deploy --only functions; VITE_RANKED_ENABLED=true npm run build; firebase deploy --only hosting.

The official Firebase Emulator Suite can verify multi-user flows without billing. From the repository root, run VITE_USE_EMULATORS=true npm run build, then E2E_EMULATORS=true firebase emulators:exec --project demo-gozie-chess --only auth,firestore,functions "npx playwright test e2e/online.spec.js". Install Chromium first via npx playwright install --with-deps chromium. For the normal production preview offline and hosting-only tests, run npm run build && npx playwright test e2e/practice.spec.js. The emulator switch can only activate on localhost and uses a demo project, not the live account. No production match should be described as verified until two accounts complete a real game.

## Engine attribution
[chess.js](https://github.com/jhlywa/chess.js) BSD-2-Clause and [Stockfish.js](https://github.com/nmrugg/stockfish.js) GPLv3. The package is pinned and the build copies GPL notice and source links beside the engine assets. Original artwork and UI. GOZIE CHESS is not affiliated with Chess.com.

## Computer arena and tournament
Choose any one of 60 individually selectable opponents in the computer lobby; tournament mode unlocks opponents sequentially after wins. Tournament progress is saved on this browser/device and is separate from ranked human Elo. Signed-in verified users can earn computer Elo by playing the default rated variant, or switch to unrated practice. The tournament uses ten-minute games as White, with no undo.

## Free-tier ranked backend
The Cloudflare Worker configuration in `wrangler.toml` uses a SQLite-backed Durable Object for server-authoritative matches, transactional Elo, and hibernating WebSockets. Firebase Auth and Firestore profiles remain in place. No service-account key is needed. The worker verifies signed Firebase ID tokens and reads users' own Firebase profile through Firestore rules. Ranked data lives in the Durable Object, and remains separate from practice. Both services must stay on their free plans; usage limits may temporarily interrupt play. Deploy the worker first, verify it, then publish the GitHub Pages workflow (no Firebase Hosting deployment is required). Do not set TEST_MODE in production. The emulator job tests two players through the same Worker routes and production game logic.

### Google OAuth callback
The default authorized Google return URI is `https://gozie-chess.firebaseapp.com/__/auth/handler`. Until the Google Cloud OAuth client also authorizes `https://gozie-chess.web.app/__/auth/handler`, the web.app Google button uses the official firebaseapp.com host; email login is unchanged. Both hosts use the same online accounts and ratings, but local browser storage (practice history and tournament progress) is origin-specific. Once the project's Google Auth Platform web client has the web.app return URI, verify the real Google chooser and build with `VITE_GOOGLE_PRIMARY_CALLBACK_READY=true` alongside the ranked Worker URL to keep sign-in on web.app.

## GitHub Pages
The `Publish GOZIE CHESS to GitHub Pages` workflow deploys the same PWA, not a separate game, to `https://henrymeraldcompany-bit.github.io/chess/`. GitHub Pages must use **GitHub Actions** as the source. The workflow runs on updates to main and can be run manually. It uses no deployment secret and keeps Firebase and Cloudflare on the existing free plans.

The build uses `BASE_PATH=/chess/` and the same production ranked Worker URL. The service worker, manifest, engine, and assets are scoped to `/chess/`; ranks and online account data are shared. Browser sign-in sessions, practice history and offline tournament progress are origin-specific. Email and Google login work directly on Pages. Google uses the Firebase OAuth helper in a popup, not a second copy of the chess app. Firebase Auth and Firestore profile/username records remain unchanged. The Pages hostname must be listed in Firebase Auth's authorized domains and in the Worker origin allowlist.

To verify the Pages build locally:
`BASE_PATH=/chess/ VITE_RANKED_WORKER_URL=https://gozie-chess-ranked.gozielive.workers.dev npm run build`, then `E2E_BASE_PATH=/chess/ npx playwright test e2e/pages.spec.js`.

## Rating integrity and responsive play
- Rated computer moves come from the server, not from the browser. The server validates each human move, owns game outcomes and clocks, updates ratings and statistics atomically, and rejects stale or duplicate submissions. Computer ratings are distinct from human ratings. The initial display is 0; a provisional 800 calculation baseline is used once games begin. Computer Elo uses K=40 for the first 30 games and K=20 thereafter. Bot strengths are nominal; the 6,000 difficulty label is not a measured 6,000 human rating.
- All 60 rated levels use the same beginner logic or Stockfish lite WASM presets as offline play. The computer engine runs in a separate Durable Object, with bounded search budgets. Your clock runs while it is your turn; the engine is not rated by network delay.
- Premoves work in both computer and human games: queue one move during the opponent's turn, cancel it, or disable premoves. It is automatically checked against the actual position and discarded if no longer legal. Promotions via premove use a queen.
- Live move submissions use the authenticated WebSocket when available, falling back to HTTPS. Optimistic board updates reconcile to authoritative server state. Unknown submissions are not blindly retransmitted.

The ladder now has 60 opponents. Levels 1–12 use a progressively more selective, mistake-prone strategy with increasing tactical awareness. Levels 13–31 use Stockfish's limited-strength settings (nominal UCI Elo up to 3100); levels 32–60 use unrestricted Stockfish Lite with increasing node and time budgets. Actual strength varies by position, hardware and available search time; the difficulty labels are not measured Elo. New rated matches fix a conservative internal opponent weight at creation, preserving previous games and earned ratings. Existing Cup progress carries forward.

## Account restoration and engine recovery
A signed-in player's identity is restored from the verified ranked mirror first, or from an authoritative Firestore read. A network failure, timeout, cached absence, or temporary ranked outage never counts as a missing profile. The browser may keep a UID-scoped cache of public identity and last confirmed statistics; it contains no authentication credentials. Online ratings remain server-authoritative and are marked stale while reconnecting. New accounts only see the profile form once the server confirms the identity does not exist.

Computer searches use the selected level's fixed budget. On interruptions, the browser and rated server retry the same position and strength at most three times automatically, using a fresh engine if necessary. Server-side persisted leases and alarms recover searches after reconnects or interrupted processes. Late replies cannot replace a newer attempt; a paused search can be manually retried. Neither player time nor ratings are penalized for an engine failure. The settings card uses a responsive rated switch and separate time/side controls, and existing game history and ratings are preserved.

### Saved sign-in
Firebase Auth now initializes with long-lived browser storage first and IndexedDB/session storage as supported fallbacks. Firebase's own persistence API retains the current session, migrates older storage where supported, and keeps credentials scoped to the same origin. Auth restoration is separate from player-profile loading. The sign-in UI prevents duplicate submissions, shows progress and human-readable errors, and preserves the email field after a failed attempt. Google uses the existing verified same-origin Firebase redirect; aliases do not initialize unused cross-origin redirect helpers. The browser's auth/session storage can still be cleared by the player or browser, and revoked accounts must authenticate again. On GitHub Pages/alternate Firebase hosts, each origin has its own browser session, so continue on the official firebaseapp.com origin for an existing Google session.
