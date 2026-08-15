import express from "express";
import { Agent } from "@cursor/sdk";
import { buildPrompt, toOpenAiChatResponse } from "./openaiAdapter.js";

const PORT = Number(process.env.PORT || process.env.CURSOR_BRIDGE_PORT || 8464);
const DEFAULT_MODEL = process.env.CURSOR_BRIDGE_MODEL || "composer-2.5";
const WORKSPACE =
  process.env.CURSOR_BRIDGE_WORKSPACE ||
  process.cwd();

const app = express();
app.use(express.json({ limit: "4mb" }));

function healthPayload() {
  return {
    status: "ok",
    service: "cursor-openai-bridge",
    modelDefault: DEFAULT_MODEL,
    workspace: WORKSPACE,
    hasCursorApiKey: Boolean(process.env.CURSOR_API_KEY),
  };
}

app.get("/health", (_req, res) => {
  res.json(healthPayload());
});

// Alias for clients that probe OpenAI-style /v1/health
app.get("/v1/health", (_req, res) => {
  res.json(healthPayload());
});

app.get("/v1/models", (_req, res) => {
  res.json({
    object: "list",
    data: [
      { id: "auto", object: "model", owned_by: "cursor" },
      { id: "composer-2.5", object: "model", owned_by: "cursor" },
      { id: DEFAULT_MODEL, object: "model", owned_by: "cursor" },
    ],
  });
});

app.post("/v1/chat/completions", async (req, res) => {
  try {
    const apiKey = resolveApiKey(req);
    if (!apiKey) {
      res.status(401).json({
        error: {
          message:
            "Missing Cursor API key. Set CURSOR_API_KEY or send Authorization: Bearer <key>.",
          type: "authentication_error",
        },
      });
      return;
    }

    if (req.body?.stream === true) {
      res.status(400).json({
        error: {
          message: "Streaming is not supported by cursor-openai-bridge.",
          type: "invalid_request_error",
        },
      });
      return;
    }

    const model =
      typeof req.body?.model === "string" && req.body.model.trim()
        ? req.body.model.trim()
        : DEFAULT_MODEL;

    const { prompt, toolName } = buildPrompt(req.body || {});
    console.log(
      `[cursor-bridge] model=${model} tool=${toolName || "-"} promptChars=${prompt.length}`,
    );

    const result = await Agent.prompt(prompt, {
      apiKey,
      model: model === "auto" ? { id: "auto" } : { id: model },
      local: {
        cwd: WORKSPACE,
        // Keep ambient Cursor settings out of the service path.
        settingSources: [],
      },
    });

    if (result.status === "error") {
      const errorMessage =
        typeof result.error === "string"
          ? result.error
          : result.error?.message || "Cursor agent run failed";
      res.status(502).json({
        error: {
          message: errorMessage,
          type: "cursor_agent_error",
          runId: result.id,
        },
      });
      return;
    }

    const text = (result.result || "").trim();
    const response = toOpenAiChatResponse({
      model,
      text,
      toolName,
    });
    res.json(response);
  } catch (err) {
    console.error("[cursor-bridge] failed", err);
    const message = err instanceof Error ? err.message : String(err);
    const retryable =
      typeof err === "object" && err !== null && "isRetryable" in err
        ? Boolean(err.isRetryable)
        : false;
    res.status(retryable ? 429 : 500).json({
      error: {
        message,
        type: "cursor_bridge_error",
        retryable,
      },
    });
  }
});

function resolveApiKey(req) {
  const header = req.header("authorization") || req.header("Authorization") || "";
  const bearer = header.match(/^Bearer\s+(.+)$/i);
  if (bearer?.[1]?.trim()) {
    return bearer[1].trim();
  }
  if (process.env.CURSOR_API_KEY?.trim()) {
    return process.env.CURSOR_API_KEY.trim();
  }
  // LangChain may send the key as api-key style via OpenAI client only as Bearer;
  // also accept x-api-key for convenience.
  const xApiKey = req.header("x-api-key");
  if (xApiKey?.trim()) {
    return xApiKey.trim();
  }
  return "";
}

app.listen(PORT, () => {
  console.log(
    `cursor-openai-bridge listening on http://localhost:${PORT}/v1 (workspace=${WORKSPACE})`,
  );
  if (!process.env.CURSOR_API_KEY) {
    console.warn(
      "CURSOR_API_KEY is not set in the environment; clients must send Authorization: Bearer <key>.",
    );
  }
});
