# Cursor OpenAI Bridge

Standalone OpenAI-compatible proxy so any OpenAI client (including Meenu's LangChain4j
`OpenAiChatModel`) can use a **Cursor API key**.

Cursor does **not** expose `/v1/chat/completions` officially. This bridge wraps
`@cursor/sdk` `Agent.prompt` and presents an OpenAI-shaped HTTP API.

## Prerequisites

- Node.js **22.13+**
- Cursor API key from [Dashboard → API Keys](https://cursor.com/dashboard/api)

## Setup & run

```bash
cd /Users/koramesh/Downloads/myrepos/cursor-openai-bridge
npm install
export CURSOR_API_KEY=crsr_...   # or cursor_...
npm start
```

Default listen address: **http://localhost:8464**

| Endpoint | Description |
|----------|-------------|
| `GET /health` | Health check |
| `GET /v1/health` | Same health check (alias) |
| `GET /v1/models` | Model list |
| `POST /v1/chat/completions` | Chat completion (non-streaming) |

### Optional env vars

```bash
export PORT=8464
export CURSOR_BRIDGE_MODEL=composer-2.5
export CURSOR_BRIDGE_WORKSPACE=/Users/koramesh/Downloads/myrepos/cursor-openai-bridge
```

### Quick test

```bash
curl -s http://localhost:8464/health

curl -s http://localhost:8464/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $CURSOR_API_KEY" \
  -d '{"model":"composer-2.5","messages":[{"role":"user","content":"Reply with OK only"}]}'
```

## Point Meenu at this bridge

In a separate terminal (Meenu backend):

```bash
export MEENU_AI_PROVIDER=cursor
export CURSOR_API_KEY=crsr_...
export MEENU_AI_MODEL=composer-2.5
# optional; this is the default when provider=cursor
export MEENU_AI_BASE_URL=http://localhost:8464/v1

cd /Users/koramesh/Downloads/myrepos/temporal-app-ai-backend
./mvnw spring-boot:run
```

## Notes

- Local SDK runtime: agent loop runs on this machine; **model inference still uses Cursor-hosted models** (billed to your Cursor plan / usage).
- Structured LangChain outputs (tools/JSON) are converted to prompts and returned as OpenAI `tool_calls` when needed.
- Streaming is not supported.
