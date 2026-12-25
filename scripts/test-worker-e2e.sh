#!/usr/bin/env bash
set -eu
npx wrangler dev --port 8787 --ip 127.0.0.1 --var FIREBASE_PROJECT:demo-gozie-chess --var TEST_MODE:true --persist-to /tmp/gozie-worker-ci-state >/tmp/gozie-worker-ci.log 2>&1 &
worker=$!
trap 'kill "$worker" 2>/dev/null || true; cat /tmp/gozie-worker-ci.log' EXIT
for i in $(seq 1 45); do
 if curl -fsS http://127.0.0.1:8787/health >/dev/null; then break; fi
 if ! kill -0 "$worker" 2>/dev/null; then exit 1; fi
 sleep 1
done
curl -fsS http://127.0.0.1:8787/health
npx playwright test e2e/online.spec.js
