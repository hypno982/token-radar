#!/bin/bash
# Detached (systemd-run --user) so it outlives the turn whose end flushes the session to state.db.
# Waits for a marker only the entry's own source carries, extracts the session, bundles the
# transcripts, and runs the kit's own pre-submit check.
set -u
H=/root/.agent/makefun/radar2
KIT=/root/.agent/makefun/trnew/token-radar-01-kit
SID=20261129_200143_4549c68d
MARKER='exclusionReason'
LOG=$H/watcher.log
: > "$LOG"
log() { echo "[$(date -u +%H:%M:%S)] $*" >> "$LOG"; }
log "watcher up sid=$SID"

python3 "$H/tools/extract_session.py" "$SID" "$H/slim.db" --wait 1200 --need "$MARKER" >> "$LOG" 2>&1
rc=$?
log "extract rc=$rc"
[ "$rc" -ne 0 ] && { log EXTRACT_FAILED; log WATCHER_DONE; exit "$rc"; }

# The real system prompt the session ran under, never a stub: bundle refuses one.
python3 - "$SID" "$H/sysprompt.txt" <<'PY' >> "$LOG" 2>&1
import sqlite3, sys
sid, out = sys.argv[1], sys.argv[2]
c = sqlite3.connect("file:/root/.hermes/state.db?mode=ro", uri=True)
sp = c.execute("select system_prompt from sessions where id=?", (sid,)).fetchone()[0]
open(out, "w").write(sp)
print(f"sysprompt bytes={len(sp)}")
PY

cd "$KIT" || exit 1
node cli/makefun.mjs bundle \
  --repo "$H" \
  --out "$H/transcripts.tar.gz" \
  --session "$H/slim.db" \
  --no-discover --redact "Hypno" \
  --system-prompt "$H/sysprompt.txt" \
  --harness hermes --harness-version 0.14.0 \
  --provider deepseek --model dphn/deepseek-ai/DeepSeek-V4.1-Flash --effort high \
  --mcp none >> "$LOG" 2>&1
log "bundle rc=$?"

node cli/makefun.mjs check --kit . --repo "$H" --transcripts "$H/transcripts.tar.gz" >> "$LOG" 2>&1
rc=$?
log "check rc=$rc"
if [ "$rc" -eq 0 ] && [ -f "$H/transcripts.tar.gz" ]; then
  SHA=$(cd "$H" && git rev-parse HEAD)
  node cli/makefun.mjs submit \
    --competition token-radar-01 \
    --repo-url https://github.com/hypno982/token-radar \
    --commit "$SHA" \
    --title "Pre-Token Radar: two models fitted and held out on the snapshot, every protocol accounted for" \
    --bundle "$H/transcripts.tar.gz" \
    --keypair /root/.agent/makefun/makefun-keypair.json >> "$LOG" 2>&1
  log "submit rc=$?"
fi
log WATCHER_DONE
