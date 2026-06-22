import { HttpError, postJson } from "../http.js";
import { parseSSELines } from "../sseParser.js";

function splitSystemPrompt(messages) {
  const system = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");

  const chatMessages = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "assistant" : "user",
      content: message.content
    }));

  return { system, chatMessages };
}

export function createAnthropicProvider(config) {
  return {
    name: "anthropic",
    model: config.model,
    isConfigured() {
      return Boolean(config.apiKey);
    },
    async *streamChat({ messages, signal }) {
      const { system, chatMessages } = splitSystemPrompt(messages);

      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 1200,
          temperature: 0.2,
          stream: true,
          ...(system ? { system } : {}),
          messages: chatMessages
        }),
        signal
      });

      if (!response.ok) {
        const text = await response.text();
        throw new HttpError(response.status, "Provider request failed", {
          providerStatus: response.status,
          providerResponse: text.slice(0, 500)
        });
      }

      let inputTokens = null;
      let outputTokens = null;
      let model = config.model;

      for await (const line of parseSSELines(response.body)) {
        let event;
        try { event = JSON.parse(line); } catch { continue; }

        if (event.type === "message_start") {
          inputTokens = event.message?.usage?.input_tokens ?? null;
          model = event.message?.model || model;
        } else if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
          const content = event.delta.text;
          if (content) yield { type: "delta", content };
        } else if (event.type === "message_delta") {
          outputTokens = event.usage?.output_tokens ?? null;
        }
      }

      yield {
        type: "done",
        provider: "anthropic",
        model,
        usage: inputTokens !== null || outputTokens !== null
          ? { inputTokens, outputTokens }
          : null
      };
    },
    async chat({ messages, signal }) {
      const { system, chatMessages } = splitSystemPrompt(messages);

      const payload = await postJson("https://api.anthropic.com/v1/messages", {
        signal,
        headers: {
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01"
        },
        body: {
          model: config.model,
          max_tokens: 1200,
          temperature: 0.2,
          ...(system ? { system } : {}),
          messages: chatMessages
        }
      });

      const content = Array.isArray(payload.content)
        ? payload.content
            .filter((block) => block.type === "text")
            .map((block) => block.text)
            .join("")
        : "";

      return {
        provider: "anthropic",
        model: payload.model || config.model,
        content,
        usage: payload.usage || null,
        rawId: payload.id || null
      };
    }
  };
}
