#!/usr/bin/env bash
# End-to-end check of a bundled llama-server: loads a tiny GGUF model and makes an OpenAI-style
# chat request with a tool, exactly the way the WealthAgent engine calls the Local AI provider.
#
#   scripts/smoke-llama-server.sh <path/to/llama-server[.exe]>
set -euo pipefail

BIN="${1:?usage: smoke-llama-server.sh <llama-server>}"
MODEL_URL="${SMOKE_MODEL_URL:-https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf}"
WORK="${RUNNER_TEMP:-/tmp}/llama-smoke"
PORT=39391
KEY="smoke-$RANDOM$RANDOM"
mkdir -p "$WORK"
MODEL="$WORK/smoke-model.gguf"

"$BIN" --version 2>&1 | head -5

if [ ! -s "$MODEL" ]; then
  curl -fL --retry 5 --retry-delay 5 -o "$MODEL" "$MODEL_URL"
fi
ls -lh "$MODEL"

LOG="$WORK/server.log"
"$BIN" -m "$MODEL" --host 127.0.0.1 --port "$PORT" -c 2048 -ngl 0 --jinja --alias smoke-model \
  --api-key "$KEY" > "$LOG" 2>&1 &
PID=$!
cleanup() {
  kill "$PID" 2> /dev/null || true
  # Git Bash on Windows: make sure the native process is gone so the exe is not locked
  if [ "${OS:-}" = "Windows_NT" ]; then taskkill //F //IM llama-server.exe > /dev/null 2>&1 || true; fi
}
trap cleanup EXIT

for i in $(seq 1 120); do
  code="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $KEY" "http://127.0.0.1:$PORT/health" || true)"
  if [ "$code" = "200" ]; then break; fi
  if ! kill -0 "$PID" 2> /dev/null; then
    cat "$LOG"
    echo "llama-server exited" >&2
    exit 1
  fi
  sleep 1
done
[ "$code" = "200" ] || { tail -50 "$LOG"; echo "not healthy" >&2; exit 1; }

# unauthenticated requests must be refused
[ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/v1/models")" = "401" ]

curl -fsS -H "Authorization: Bearer $KEY" "http://127.0.0.1:$PORT/v1/models" | tee "$WORK/models.json"
grep -q smoke-model "$WORK/models.json"

cat > "$WORK/req.json" << 'JSON'
{
  "model": "smoke-model",
  "temperature": 0,
  "max_tokens": 128,
  "messages": [
    {"role": "system", "content": "You are WealthAgent, a trading assistant. Use tools when useful."},
    {"role": "user", "content": "What is the current price of XAUUSD? Use the get_price tool."}
  ],
  "tools": [{
    "type": "function",
    "function": {
      "name": "get_price",
      "description": "Get the latest price of a symbol",
      "parameters": {"type": "object", "properties": {"symbol": {"type": "string"}}, "required": ["symbol"]}
    }
  }]
}
JSON
curl -fsS -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  --data @"$WORK/req.json" "http://127.0.0.1:$PORT/v1/chat/completions" | tee "$WORK/resp.json"
echo
grep -q '"choices"' "$WORK/resp.json"
if grep -q '"tool_calls"' "$WORK/resp.json"; then
  echo "tool call returned ✔"
else
  echo "::warning::model answered without a tool call (tiny smoke model); chat API works"
fi
echo "llama-server smoke test passed"
