import { HttpError, postJson } from "../http.js";
import { parseSSELines } from "../sseParser.js";

export function createOpenAIProvider(config) {
  return {
    name: "openai",
    model: config.model,
    isConfigured() {
      return Boolean(config.apiKey);
    },
    async *streamChat({ messages, signal }) {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.apiKey}`
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          stream: true,
          temperature: 0.2,
          stream_options: { include_usage: true }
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
        if (line === "[DONE]") break;
        let chunk;
        try { chunk = JSON.parse(line); } catch { continue; }

        const content = chunk.choices?.[0]?.delta?.content;
        if (content) yield { type: "delta", content };

        if (chunk.usage) {
          usage = {
            inputTokens: chunk.usage.prompt_tokens ?? null,
            outputTokens: chunk.usage.completion_tokens ?? null
          };
        }
      }

      yield { type: "done", provider: "openai", model: config.model, usage };
    },
    async chat({ messages, signal }) {
      const payload = await postJson("https://api.openai.com/v1/chat/completions", {
        signal,
        headers: {
          authorization: `Bearer ${config.apiKey}`
        },
        body: {
          model: config.model,
          messages,
          temperature: 0.2
        }
      });

      return {
        provider: "openai",
        model: payload.model || config.model,
        content: payload.choices?.[0]?.message?.content || "",
        usage: payload.usage || null,
        rawId: payload.id || null
      };
    }
  };
}
