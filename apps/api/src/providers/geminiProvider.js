import { HttpError, postJson } from "../http.js";
import { parseSSELines } from "../sseParser.js";

function toGeminiContents(messages) {
  return messages.map((message) => {
    const role = message.role === "assistant" ? "model" : "user";
    const prefix = message.role === "system" ? "System instruction:\n" : "";

    return {
      role,
      parts: [{ text: `${prefix}${message.content}` }]
    };
  });
}

export function createGeminiProvider(config) {
  return {
    name: "gemini",
    model: config.model,
    isConfigured() {
      return Boolean(config.apiKey);
    },
    async *streamChat({ messages, signal }) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        config.model
      )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(config.apiKey)}`;

      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contents: toGeminiContents(messages),
          generationConfig: { temperature: 0.2 }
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

      let usage = null;

      for await (const line of parseSSELines(response.body)) {
        let chunk;
        try { chunk = JSON.parse(line); } catch { continue; }

        const content = chunk.candidates?.[0]?.content?.parts
          ?.map((part) => part.text || "")
          .join("");

        if (content) yield { type: "delta", content };

        if (chunk.usageMetadata) {
          usage = {
            inputTokens: chunk.usageMetadata.promptTokenCount ?? null,
            outputTokens: chunk.usageMetadata.candidatesTokenCount ?? null
          };
        }
      }

      yield { type: "done", provider: "gemini", model: config.model, usage };
    },
    async chat({ messages, signal }) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        config.model
      )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;

      const payload = await postJson(url, {
        signal,
        body: {
          contents: toGeminiContents(messages),
          generationConfig: {
            temperature: 0.2
          }
        }
      });

      const content =
        payload.candidates?.[0]?.content?.parts
          ?.map((part) => part.text || "")
          .join("") || "";

      return {
        provider: "gemini",
        model: config.model,
        content,
        usage: payload.usageMetadata || null,
        rawId: null
      };
    }
  };
}
