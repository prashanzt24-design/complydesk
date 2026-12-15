#!/bin/bash
# Runs the app's data layer against the local Firebase emulators (see android/README.md).
# Needs: firebase-tools, Java, Node 22; emulators NOT already running.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LOG="$(mktemp -d)"
cleanup() { kill "${EMU_PID:-}" "${SHIM_PID:-}" 2>/dev/null || true; }
trap cleanup EXIT

(cd "$ROOT/backend/functions" && npm run -s build)
(cd "$ROOT" && firebase emulators:start --project demo-complydesk --only auth,firestore,functions,storage > "$LOG/emulators.log" 2>&1) &
EMU_PID=$!
for _ in $(seq 1 90); do grep -q "All emulators ready" "$LOG/emulators.log" && break; sleep 2; done
grep -q "All emulators ready" "$LOG/emulators.log" || { echo "Emulators did not start; see $LOG/emulators.log"; exit 1; }

(cd "$ROOT/backend/functions" && FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199 GCLOUD_PROJECT=demo-complydesk npm run -s seed:demo > "$LOG/seed.json")

python3 "$ROOT/android/scripts/storage_header_shim.py" &
SHIM_PID=$!
sleep 1

cd "$ROOT/android"
./gradlew :app:testDebugUnitTest --rerun --tests '*EmulatorFlowTest' \
  -Pcomplydesk.e2e=true -Pcomplydesk.e2e.storagePort=9198 "$@"
