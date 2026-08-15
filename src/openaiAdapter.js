/**
 * Adapts OpenAI chat-completions requests/responses for Cursor Agent.prompt.
 * LangChain4j AiServices often send tools for structured output — we ask Cursor
 * for JSON args and wrap them back as OpenAI tool_calls.
 */

export function buildPrompt(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const toolName = tools[0]?.function?.name || tools[0]?.name || null;

  const parts = [];
  parts.push(
    "You are a precise API assistant used by a Java LangChain service.",
    "Follow the instructions exactly. Do not browse the web. Do not edit files.",
    "Do not explain your reasoning unless asked.",
  );

  for (const message of messages) {
    const role = message?.role || "user";
    const content = flattenContent(message?.content);
    if (!content) continue;
    parts.push(`\n### ${role.toUpperCase()}\n${content}`);
  }

  if (tools.length > 0) {
    const primary = tools[0];
    const name = primary?.function?.name || primary?.name || "submit_result";
    const parameters =
      primary?.function?.parameters || primary?.parameters || { type: "object" };
    parts.push(
      "\n### STRUCTURED OUTPUT REQUIRED",
      `Return ONLY a single JSON object that is valid arguments for tool/function "${name}".`,
      "Do not wrap it in markdown fences. Do not include the tool name. JSON only.",
      "Schema:",
      JSON.stringify(parameters, null, 2),
    );
  } else if (body.response_format?.type === "json_object" || body.response_format?.json_schema) {
    parts.push(
      "\n### STRUCTURED OUTPUT REQUIRED",
      "Return ONLY valid JSON. No markdown fences. No commentary.",
    );
    if (body.response_format?.json_schema) {
      parts.push("Schema:", JSON.stringify(body.response_format.json_schema, null, 2));
    }
  } else {
    parts.push(
      "\n### OUTPUT",
      "Reply with the final answer only. No preamble.",
    );
  }

  return { prompt: parts.join("\n"), toolName };
}

export function toOpenAiChatResponse({ model, text, toolName }) {
  const id = `chatcmpl_cursor_${Date.now()}`;
  const cleaned = stripCodeFences(text);

  if (toolName) {
    const argsJson = extractJsonObject(cleaned) ?? "{}";
    return {
      id,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [
        {
          index: 0,
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: `call_${Date.now()}`,
                type: "function",
                function: {
                  name: toolName,
                  arguments: argsJson,
                },
              },
            ],
          },
        },
      ],
      usage: {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      },
    };
  }

  return {
    id,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        finish_reason: "stop",
        message: {
          role: "assistant",
          content: cleaned,
        },
      },
    ],
    usage: {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
    },
  };
}

function flattenContent(content) {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part?.type === "text") return part.text || "";
        return typeof part?.text === "string" ? part.text : JSON.stringify(part);
      })
      .filter(Boolean)
      .join("\n");
  }
  return String(content);
}

function stripCodeFences(text) {
  const trimmed = (text || "").trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function extractJsonObject(text) {
  const trimmed = stripCodeFences(text);
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    // fall through
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const slice = trimmed.slice(start, end + 1);
    try {
      JSON.parse(slice);
      return slice;
    } catch {
      return null;
    }
  }
  return null;
}
