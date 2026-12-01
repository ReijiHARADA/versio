#!/usr/bin/env bash
# Layer B — Packaged UI E2E via Accessibility / System Events (real .app UI).
#
# Constraint: WKWebView AX text selection is unreliable. Selection is synthesized
# once in-page; Save / Search / Export remain external UI actions.
#
# Asserts: Library → Reader → annotation mark → search hits → export file
#          → quit → relaunch → Reader → persisted annotation mark
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
APP_PATH="${VERSIO_APP_PATH:-$ROOT/src-tauri/target/release/bundle/macos/Versio.app}"
ARTIFACT_DIR="$ROOT/scripts/packaged-e2e/artifacts/ui"
FIXTURE_PDF="${VERSIO_E2E_FIXTURE:-$ROOT/test-fixtures/generated-pdfs/single-column.pdf}"
if [[ ! -f "$FIXTURE_PDF" ]]; then
  FIXTURE_PDF="$ROOT/scripts/packaged-e2e/fixture-tiny.pdf"
fi
ACCEPTANCE_HOME="${VERSIO_UI_E2E_HOME:-${VERSIO_ACCEPTANCE_HOME:-$ARTIFACT_DIR/app-data-$$}}"
# The UI harness isolates application data by replacing HOME. The memo step
# needs translated text, so put the PLaMo model into the isolated app data up
# front instead of letting the app download 1.8 GB mid-test. Defaults to the
# everyday Versio's model; CI downloads it into the same place first.
PLAMO_MODEL_FILE="plamo-3-translate-2b-Q4_K_M.gguf"
HOST_PLAMO_MODEL="${VERSIO_UI_E2E_MODEL:-$HOME/Library/Application Support/com.harada.versio/models/$PLAMO_MODEL_FILE}"
LOG_FILE="$ARTIFACT_DIR/app.log"
STEP_FILE="$ARTIFACT_DIR/step.txt"
AX_DUMP="$ARTIFACT_DIR/ax-tree.txt"
SUPPORT_REL="Library/Application Support/com.harada.versio"

mkdir -p "$ARTIFACT_DIR"
rm -rf "$ACCEPTANCE_HOME"
mkdir -p "$ACCEPTANCE_HOME"
: >"$LOG_FILE"
if [[ -f "$HOST_PLAMO_MODEL" ]]; then
  mkdir -p "$ACCEPTANCE_HOME/$SUPPORT_REL/models"
  # Hard link: no extra disk. Copy-on-write clone when on another volume.
  ln "$HOST_PLAMO_MODEL" "$ACCEPTANCE_HOME/$SUPPORT_REL/models/$PLAMO_MODEL_FILE" 2>/dev/null ||
    cp -c "$HOST_PLAMO_MODEL" "$ACCEPTANCE_HOME/$SUPPORT_REL/models/$PLAMO_MODEL_FILE"
else
  echo "FAIL: PLaMo model not found at $HOST_PLAMO_MODEL (set VERSIO_UI_E2E_MODEL)." | tee -a "$LOG_FILE"
  exit 1
fi
echo "init" >"$STEP_FILE"

fail() {
  echo "FAIL: $*" | tee -a "$LOG_FILE"
  echo "step=$(cat "$STEP_FILE" 2>/dev/null || echo unknown)" | tee -a "$LOG_FILE"
  echo "app-data=$ACCEPTANCE_HOME" | tee -a "$LOG_FILE"
  if [[ -d "$ACCEPTANCE_HOME" ]]; then
    find "$ACCEPTANCE_HOME" -maxdepth 6 -type f 2>/dev/null | head -160 >>"$LOG_FILE" || true
  fi
  RESULT="$(find "$ACCEPTANCE_HOME" -path '*/_acceptance/ui-result.json' 2>/dev/null | head -1 || true)"
  if [[ -n "$RESULT" && -f "$RESULT" ]]; then
    echo "--- ui-result ---" >>"$LOG_FILE"
    cat "$RESULT" >>"$LOG_FILE" || true
    grep -E '"(step|detail)"' "$RESULT" || true # job log, in case artifacts are unavailable
    cp "$RESULT" "$ARTIFACT_DIR/ui-result.json" 2>/dev/null || true
  fi
  osascript <<'OSA' >"$AX_DUMP" 2>>"$LOG_FILE" || true
tell application "System Events"
  set procs to name of every process whose background only is false
  return procs as text
end tell
OSA
  screencapture -x "$ARTIFACT_DIR/failure.png" 2>/dev/null || true
  # Do not leave the app running: a stale instance steals focus from the next run.
  if [[ -n "${APP_PID:-}" ]]; then kill "$APP_PID" 2>/dev/null || true; fi
  exit 1
}

step() {
  echo "$1" | tee "$STEP_FILE"
  echo "==> $1" | tee -a "$LOG_FILE"
}

if [[ "$(uname -s)" != "Darwin" ]]; then
  fail "UI E2E requires macOS"
fi
if [[ ! -d "$APP_PATH" ]]; then
  fail "app not found: $APP_PATH"
fi

if [[ ! -f "$FIXTURE_PDF" ]]; then
  python3 - "$ROOT/scripts/packaged-e2e/fixture-tiny.pdf" <<'PY'
import sys
from pathlib import Path
path = Path(sys.argv[1])
path.parent.mkdir(parents=True, exist_ok=True)
path.write_bytes(b"""%PDF-1.1
1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj
2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj
3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj
4 0 obj<< /Length 55 >>stream
BT /F1 12 Tf 72 720 Td (Acceptance Fixture) Tj ET
endstream
endobj
5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000266 00000 n 
0000000372 00000 n 
trailer<< /Size 6 /Root 1 0 R >>
startxref
445
%%EOF
""")
PY
  FIXTURE_PDF="$ROOT/scripts/packaged-e2e/fixture-tiny.pdf"
fi

BIN="$APP_PATH/Contents/MacOS/app"
if [[ ! -x "$BIN" ]]; then
  BIN=$(find "$APP_PATH/Contents/MacOS" -type f -perm +111 | head -1)
fi
[[ -x "$BIN" ]] || fail "executable not found"

# Another running Versio (any build: same identifier, same process name "app")
# takes over through the single-instance plugin: the E2E instance never shows a
# window and System Events resolves "app" to the other process. Refuse early.
PROC_NAME="$(basename "$BIN")"
if pgrep -f "/Contents/MacOS/$PROC_NAME\$" >/dev/null 2>&1; then
  echo "FAIL: another Versio is running (pid $(pgrep -f "/Contents/MacOS/$PROC_NAME\$" | tr '\n' ' ')). Quit it before UI E2E." >&2
  exit 1
fi

SHORT_FIXTURE="$ARTIFACT_DIR/Acceptance.pdf"
cp "$FIXTURE_PDF" "$SHORT_FIXTURE"

find_ui_result() {
  find "$ACCEPTANCE_HOME" -path '*/_acceptance/ui-result.json' 2>/dev/null | head -1 || true
}

wait_ui_step() {
  local want="$1"
  local timeout_s="${2:-240}"
  for _ in $(seq 1 "$timeout_s"); do
    local result
    result="$(find_ui_result)"
    if [[ -n "$result" && -f "$result" ]]; then
      cp "$result" "$ARTIFACT_DIR/ui-result.json" 2>/dev/null || true
      if python3 - "$result" "$want" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
want = sys.argv[2]
step = data.get("step") or ""
ok = bool(data.get("ok"))
phase = data.get("phase") or "initial"

def has_ann():
    return bool(data.get("annotationVisible"))

if want == "ui_library_card_visible":
    sys.exit(0 if step in {
        "ui_library_card_visible",
        "ui_relaunch_library_card_visible",
        "ui_reader_visible",
        "ui_reader_smoke_ready",
        "ui_relaunch_reader_visible",
        "ui_core_flow_ready",
        "ui_relaunch_annotation_visible",
    } else 1)
if want == "ui_reader_visible":
    sys.exit(0 if "reader" in step or step in {"ui_core_flow_ready", "ui_relaunch_annotation_visible"} else 1)
if want == "ui_memo_open":
    sys.exit(0 if step == "ui_memo_open" or has_ann() else 1)
if want == "ui_annotation_visible":
    sys.exit(0 if has_ann() or step in {"ui_annotation_visible", "ui_core_flow_ready"} else 1)
if want == "ui_search_hits_visible":
    sys.exit(0 if data.get("searchVisible") or step in {"ui_search_hits_visible", "ui_core_flow_ready"} else 1)
if want == "ui_export_completed":
    sys.exit(0 if data.get("exportCompleted") and int(data.get("exportBytes") or 0) > 0 else 1)
if want == "ui_core_flow_ready":
    sys.exit(0 if ok and step == "ui_core_flow_ready" and data.get("exportCompleted") and has_ann() and data.get("searchVisible") else 1)
if want == "ui_relaunch_annotation_visible":
    sys.exit(0 if phase == "relaunch" and has_ann() and step == "ui_relaunch_annotation_visible" and ok else 1)
sys.exit(1)
PY
      then
        return 0
      fi
    fi
    sleep 1
  done
  # A third argument "soft" returns 1 instead of failing, so the caller can retry.
  [[ "${3:-}" == "soft" ]] && return 1
  fail "timeout waiting for UI step=$want"
}

# ax_click_by_label LABEL [press|enter|focus]: act on the first element whose
# AX description or title contains LABEL (default AXPress).
ax_click_by_label() {
  local label="$1" mode="${2:-press}"
  # `entire contents` returns references that fail inside the WKWebView web
  # area, so walk UI elements recursively and AXPress the first match.
  osascript - "$label" "${PROC_NAME:-}" "$mode" <<'OSA' || return 1
global targetLabel, found, clickMode, targetProc
on walk(el, depth)
  if found or depth > 40 then return
  tell application "System Events"
    set kids to {}
    try
      set kids to UI elements of el
    end try
    repeat with k in kids
      if found then return
      set lab to ""
      try
        set lab to value of attribute "AXDescription" of k
      end try
      if lab is missing value then set lab to ""
      set titleVal to ""
      try
        set titleVal to title of k
      end try
      if titleVal is missing value then set titleVal to ""
      if lab contains targetLabel or titleVal contains targetLabel then
        -- AXPress on a WKWebView element with role="button" (the paper card)
        -- does not reach React's onClick: mode "enter" focuses it and presses
        -- Return instead. Mode "focus" only focuses (text fields).
        if clickMode is "focus" or clickMode is "enter" then
          try
            set value of attribute "AXFocused" of k to true
            delay 0.3
            if clickMode is "enter" then
              -- Key events go to the frontmost app; the terminal may have taken focus back.
              set frontmost of targetProc to true
              delay 0.2
              key code 36
            end if
            set found to true
            return
          end try
        end if
        try
          perform action "AXPress" of k
          set found to true
          return
        end try
        try
          click k
          set found to true
          return
        end try
      end if
      my walk(k, depth + 1)
    end repeat
  end tell
end walk
on run argv
  set targetLabel to item 1 of argv
  set procName to item 2 of argv
  set clickMode to item 3 of argv
  set found to false
  with timeout of 60 seconds
    tell application "System Events"
      if procName is not "" then
        set proc to first process whose name is procName
      else
        set proc to first process whose frontmost is true
      end if
      -- The window is only exposed to AX while Versio is frontmost, and the
      -- terminal running this script can take focus back at any time.
      set targetProc to proc
      set frontmost of proc to true
      repeat 40 times
        if (count of windows of proc) > 0 then exit repeat
        delay 0.25
      end repeat
      delay 0.3
      try
        click button targetLabel of window 1 of proc
        return "clicked"
      end try
      set wins to windows of proc
    end tell
    repeat with w in wins
      my walk(contents of w, 0)
      if found then return "pressed"
    end repeat
  end timeout
  error "element not found: " & targetLabel
end run
OSA
}

# Open the first paper card, retrying while the Reader has not appeared.
open_paper_card() {
  local attempt
  for attempt in 1 2 3; do
    # Cards are labelled "論文 <title>"; a bare "論文" also matches the sidebar.
    # Prefer the fixture over the bundled Introduction paper, which may sort first.
    ax_click_by_label "論文 SINGLECOL" enter || ax_click_by_label "論文 " enter || true
    for _ in $(seq 1 10); do
      local result
      result="$(find_ui_result)"
      if [[ -n "$result" ]] && grep -qE '"step": *"[^"]*(reader|annotation|memo|search|export|core_flow)' "$result" 2>/dev/null; then
        return 0
      fi
      sleep 1
    done
    echo "card open attempt $attempt did not reach the Reader; retrying" >>"$LOG_FILE"
  done
}

launch_app() {
  step "launch app (UI E2E)"
  # Use the same Tauri read_dropped_pdf + startBackgroundImport path as a
  # selected PDF, while avoiding the flaky native picker/IME interaction in
  # deterministic packaged UI runs.
  local acceptance_enabled=1
  if [[ "${VERSIO_UI_E2E_SMOKE_ONLY:-0}" == "1" ]]; then
    acceptance_enabled=0
  fi
  HOME="$ACCEPTANCE_HOME" \
  VERSIO_ACCEPTANCE="$acceptance_enabled" \
  VERSIO_ACCEPTANCE_HOME="$ACCEPTANCE_HOME" \
  VERSIO_ACCEPTANCE_FIXTURE="$SHORT_FIXTURE" \
  VERSIO_UI_E2E=1 \
  VERSIO_UI_E2E_SMOKE_ONLY="${VERSIO_UI_E2E_SMOKE_ONLY:-0}" \
  VERSIO_UI_E2E_DIRECT_IMPORT=1 \
  VERSIO_UI_E2E_HOME="$ACCEPTANCE_HOME" \
  VERSIO_UI_E2E_FIXTURE="$SHORT_FIXTURE" \
    "$BIN" >>"$LOG_FILE" 2>&1 &
  APP_PID=$!
  echo "pid=$APP_PID" >>"$LOG_FILE"
  sleep 4
  if ! kill -0 "$APP_PID" 2>/dev/null; then
    fail "app exited immediately after launch"
  fi
  # The Tauri launcher can leave another app (for example Notion Calendar)
  # frontmost even though the Versio process is alive.  Accessibility
  # actions are then delivered to that app and the smoke run reports a false
  # timeout.  Activate by bundle/application name unconditionally, then use
  # the PID as a best-effort fallback for dev builds with a different name.
  osascript -e 'tell application "Versio" to activate' 2>/dev/null || true
  osascript -e 'tell application "System Events" to set frontmost of first process whose name is "'"$PROC_NAME"'" to true' 2>/dev/null || true
  osascript -e 'tell application "System Events" to set frontmost of first process whose unix id is '"$APP_PID"' to true' 2>/dev/null || true
  osascript -e 'tell application "Versio" to activate' 2>/dev/null || true
  sleep 1
}

quit_app() {
  step "quit app"
  if [[ -n "${APP_PID:-}" ]] && kill -0 "$APP_PID" 2>/dev/null; then
    kill "$APP_PID" 2>/dev/null || true
    wait "$APP_PID" 2>/dev/null || true
  fi
  # Quit only the instance this script launched (by pid); quitting "Versio" by name
  # would also close a user's running Versio.
  sleep 2
}

choose_pdf_via_open_panel() {
  step "UI import via Open panel"
  if [[ "${VERSIO_UI_E2E_DIRECT_IMPORT:-1}" == "1" ]]; then
    step "UI fixture import via Tauri read_dropped_pdf"
    return 0
  fi
  # WKWebView exposes the button tree shortly after the native window exists.
  # Retry boundedly instead of allowing the first startup-time AX walk to
  # block the whole acceptance run.
  for _ in 1 2 3; do
    # 「論文を追加」 opens a popover; its first action picks a PDF.
    ax_click_by_label "論文を追加" && sleep 0.5 && ax_click_by_label "PDF ファイルを選択" && break
    sleep 2
  done
  sleep 1
  # Paste the POSIX path. `keystroke "$SHORT_FIXTURE"` is altered by an
  # active Japanese IME (for example `-`/`.` become full-width glyphs), which
  # leaves NSOpenPanel on an unresolved Go-to-Folder sheet.
  printf '%s' "$SHORT_FIXTURE" | pbcopy
  osascript <<OSA || fail "open panel navigation failed"
tell application "System Events"
  set p to first process whose unix id is $APP_PID
  set frontmost of p to true
  keystroke "g" using {command down, shift down}
  delay 0.6
  keystroke "v" using {command down}
  delay 1
  -- The Go-to-Folder sheet resolves the pasted file before the open panel
  -- receives a second Enter. Keep the app frontmost and send that second
  -- confirmation after the selection is visible.
  key code 36
  delay 1
  set frontmost of p to true
  key code 36
end tell
OSA
}

assert_export_file() {
  step "assert export file on disk"
  python3 - "$ARTIFACT_DIR/ui-result.json" "$ACCEPTANCE_HOME" <<'PY' || fail "export file missing or empty"
import json, sys, os
from pathlib import Path
marker = json.loads(Path(sys.argv[1]).read_text())
home = Path(sys.argv[2])
assert marker.get("exportCompleted") is True, marker
assert int(marker.get("exportBytes") or 0) > 0, marker
exported = marker.get("exportedPath") or ""
candidates = []
if exported:
    candidates.append(Path(exported))
candidates.extend(home.glob("**/_acceptance/exports/*"))
found = None
for p in candidates:
    if p.is_file() and p.stat().st_size > 0:
        found = p
        break
assert found is not None, f"no non-empty export file; marker={marker}"
print("export ok", found, "bytes", found.stat().st_size)
PY
}

launch_app
choose_pdf_via_open_panel

step "wait library card"
wait_ui_step "ui_library_card_visible" "${VERSIO_UI_E2E_LIBRARY_TIMEOUT_S:-180}"

step "open paper card"
# Cards are labelled "論文 <title>"; a bare "論文" also matches the sidebar ("すべての論文").
open_paper_card
wait_ui_step "ui_reader_visible" "${VERSIO_UI_E2E_READER_TIMEOUT_S:-120}"

if [[ "${VERSIO_UI_E2E_SMOKE_ONLY:-0}" == "1" ]]; then
  step "reader smoke verified"
  python3 - "$ARTIFACT_DIR/ui-result.json" <<'PY' || fail "reader smoke marker failed"
import json, sys
data = json.load(open(sys.argv[1]))
assert data.get("ok") is True, data
assert data.get("step") == "ui_reader_smoke_ready", data
print("reader smoke ok", data.get("paperTitleHint"))
PY
  quit_app
  step "done"
  echo "OK packaged UI E2E reader smoke. Artifacts: $ARTIFACT_DIR" | tee -a "$LOG_FILE"
  exit 0
fi

step "save memo via UI"
# The watcher synthesizes the selection once the translation text renders.
type_memo() {
  # The watcher keeps the memo field focused; AX focus is a best effort.
  ax_click_by_label "メモを入力" focus || true
  osascript - "$PROC_NAME" <<'OSA' || true
on run argv
  tell application "System Events"
    -- The memo textarea is focused on open; make sure Versio gets the keys
    -- and that a Japanese IME does not convert them (key code 102 = 英数).
    set frontmost of process (item 1 of argv) to true
    delay 0.5
    key code 102
    keystroke "ui-e2e-note"
    delay 0.2
    -- Enter saves the memo (MemoPopover). CI runners do not expose the
    -- popover's buttons to AX, so do not rely on clicking "メモを保存".
    key code 36
    delay 0.2
  end tell
end run
OSA
}
# The memo can close before the keys land (focus races on CI runners); the
# watcher then selects again, so retry the whole memo step.
memo_saved=0
for attempt in 1 2 3; do
  wait_ui_step "ui_memo_open" "${VERSIO_UI_E2E_MEMO_TIMEOUT_S:-180}"
  sleep 1
  type_memo
  if wait_ui_step "ui_annotation_visible" 20 soft; then memo_saved=1; break; fi
  echo "memo attempt $attempt did not save; retrying ($(grep -o '"detail": *"[^"]*"' "$(find_ui_result)" 2>/dev/null))" | tee -a "$LOG_FILE"
done
[[ "$memo_saved" == 1 ]] || wait_ui_step "ui_annotation_visible" 30

step "open search UI and query"
# ⌘F opens in-paper search ("検索" alone would also match library search).
QUERY="${VERSIO_UI_E2E_SEARCH_QUERY:-SINGLECOL}"
type_search_query() {
  osascript - "$PROC_NAME" "$QUERY" <<'OSA' || true
on run argv
  tell application "System Events"
    set frontmost of process (item 1 of argv) to true
    delay 0.5
    keystroke "f" using {command down}
    delay 0.6
    key code 102
    keystroke (item 2 of argv)
  end tell
end run
OSA
  sleep 2
}
# ⌘F can land while another app holds focus; retry once before failing.
type_search_query
wait_ui_step "ui_search_hits_visible" 30 soft || {
  type_search_query
  wait_ui_step "ui_search_hits_visible" 60
}

step "open export UI and run export"
ax_click_by_label "書き出す" || true
sleep 1
ax_click_by_label "書き出しを実行" || true
# Prefer the confirm control inside the dialog
ax_click_by_label "書き出す" || true
wait_ui_step "ui_export_completed" 90
assert_export_file

wait_ui_step "ui_core_flow_ready" 30

quit_app
launch_app
step "relaunch: open paper and require annotation mark in Reader UI"
sleep 5
wait_ui_step "ui_library_card_visible" 120
# Cards are labelled "論文 <title>"; a bare "論文" also matches the sidebar ("すべての論文").
open_paper_card
sleep 3
wait_ui_step "ui_relaunch_annotation_visible" 120

python3 - "$ARTIFACT_DIR/ui-result.json" <<'PY' || fail "relaunch annotation assert failed"
import json, sys
data = json.load(open(sys.argv[1]))
assert data.get("phase") == "relaunch", data
assert data.get("annotationVisible") is True, data
assert data.get("step") == "ui_relaunch_annotation_visible", data
assert data.get("ok") is True, data
print("relaunch annotation ok", data.get("paperTitleHint"))
PY

quit_app

step "done"
echo "OK packaged UI E2E (export + relaunch annotation). Artifacts: $ARTIFACT_DIR" | tee -a "$LOG_FILE"
