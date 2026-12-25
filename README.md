# GOZIE CHESS
An installable mobile-first chess PWA by Gozie. A responsive green/cream board, original branding, legal move validation and 40 increasing computer difficulty levels (100–4,000 GOZIE bot difficulty points). Those points are not independently calibrated human Elo. Online human ratings are separate, start at 800 and use server-authoritative Elo.

## Development
Run npm ci, npm test, npm run build, and npm run preview.
The production build contains local Stockfish WASM, chess.js, installable icons and a versioned service worker. The first visit requires connectivity; after caching, practice games work offline. Online authentication and matches require connectivity.

## Firebase
Project gozie-chess. Email/password and Google providers are configured. The web configuration is a public Firebase client identifier, not a server secret. No credentials, tokens or service-account keys belong in this repo.

- Enable Standard Firestore in an appropriate region, starting in locked mode.
- Deploy firestore.rules before signup. They reserve a canonical handle transactionally alongside a profile, allow participant-only game reads, and forbid browser writes to ranked games, challenges and ratings.
- Deploy functions/ (Node 22) for challenge creation/acceptance, validated moves and clocks, resignation, timeout and exactly-once rating updates. Blaze billing is required for production Functions. The client does not fake online play when functions are unavailable.
- Deploy dist/ to Firebase Hosting.

Commands: npm ci --prefix functions; firebase login; firebase deploy --only firestore:rules,hosting. After the project owner approves billing and enables Blaze: firebase deploy --only functions.

The official Firebase Emulator Suite can verify multi-user flows without billing. No production match should be described as verified until two accounts complete a real game.

## Engine attribution
[chess.js](https://github.com/jhlywa/chess.js) BSD-2-Clause and [Stockfish.js](https://github.com/nmrugg/stockfish.js) GPLv3. The package is pinned and the build copies GPL notice and source links beside the engine assets. Original artwork and UI. GOZIE CHESS is not affiliated with Chess.com.
