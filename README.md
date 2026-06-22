# Second Brain AI API

Gateway de IA pessoal para Obsidian vault. Roteia chamadas de chat entre múltiplos provedores de LLM (OpenAI, Anthropic, Gemini) com fallback automático, circuit breaker, rate limiting, streaming SSE e logging persistente.

Nenhum plugin do Obsidian, script externo ou cliente MCP acessa chaves de API diretamente — tudo passa por este gateway.

---

## Por que este projeto existe

Ter três provedores de IA configurados separadamente em cada ferramenta é frágil: chaves expostas em vários lugares, sem fallback quando um provider falha, sem rastreabilidade de custo. Este serviço centraliza tudo em um único endpoint local.

---

## Stack

| Componente | Tecnologia |
|-----------|-----------|
| Runtime | Node.js >= 20 |
| HTTP | `node:http` nativo |
| Testes | `node:test` nativo |
| Providers | OpenAI, Anthropic, Gemini via `fetch` nativo |
| Logging | NDJSON append em arquivo local |
| Dependências npm | **Zero** |

---

## Funcionalidades

- **Fallback automático** — percorre providers configurados em ordem até obter resposta
- **Circuit breaker por provider** — bloqueia após N falhas consecutivas; libera após cooldown configurável
- **Penalidade por lentidão** — responses acima de `AI_PROVIDER_SLOW_MS` penalizam o circuit breaker
- **Rate limiting** — janela fixa em memória por senha/cliente; retorna `429` com `Retry-After`
- **Streaming SSE** — `/api/ai/chat/stream` com fallback antes do primeiro chunk; normalizado entre providers
- **Logging NDJSON** — cada tentativa gravada em `apps/api/logs/attempts.ndjson` (fire-and-forget, sem bloquear requests)
- **Zero dependências npm** — apenas APIs nativas do Node.js

---

## Endpoints

### `GET /health`

Sem autenticação. Retorna status do serviço e providers configurados.

```json
{
  "status": "ok",
  "service": "second-brain-ai-api",
  "authConfigured": true,
  "providers": {
    "openai": { "configured": true, "model": "gpt-4o-mini" },
    "anthropic": { "configured": true, "model": "claude-3-5-haiku-latest" },
    "gemini": { "configured": false, "model": "gemini-1.5-flash" }
  },
  "providerRuntime": {
    "openai": { "state": "available", "failureCount": 0 },
    "anthropic": { "state": "available", "failureCount": 0 }
  }
}
```

---

### `GET /api/ai/providers`

Requer `x-api-password`. Retorna estado operacional dos providers (circuit breaker).

```bash
curl http://localhost:3333/api/ai/providers \
  -H "x-api-password: $AUTH_PASSWORD"
```

---

### `POST /api/ai/chat`

Requer `x-api-password`. Chat não-streaming com fallback automático.

**Request:**
```json
{
  "messages": [
    { "role": "system", "content": "Você é um assistente de Second Brain." },
    { "role": "user",   "content": "Resuma minhas notas sobre Zettelkasten." }
  ],
  "providerOrder": ["anthropic", "openai"]
}
```

O campo `providerOrder` é opcional — substitui a ordem padrão definida em `AI_PROVIDER_ORDER`.

**Response `200`:**
```json
{
  "requestId": "a1b2c3d4-...",
  "provider": "anthropic",
  "model": "claude-3-5-haiku-latest",
  "content": "Zettelkasten é um método de...",
  "usage": { "input_tokens": 42, "output_tokens": 120 },
  "attempts": [
    { "provider": "anthropic", "status": "success", "latencyMs": 843 }
  ]
}
```

**Response `502`** (todos os providers falharam):
```json
{
  "error": "No AI provider completed the request",
  "requestId": "...",
  "attempts": [
    { "provider": "openai",    "status": "failed",  "reason": "AbortError", "latencyMs": 30001 },
    { "provider": "anthropic", "status": "failed",  "reason": "HttpError",  "latencyMs": 250  }
  ]
}
```

---

### `POST /api/ai/chat/stream`

Requer `x-api-password`. Streaming SSE com fallback entre providers antes do primeiro chunk.

```bash
curl -N -X POST http://localhost:3333/api/ai/chat/stream \
  -H "x-api-password: $AUTH_PASSWORD" \
  -H "content-type: application/json" \
  -d '{"messages":[{"role":"user","content":"Olá, tudo bem?"}]}'
```

**Response** (`Content-Type: text/event-stream`):
```
data: {"type":"delta","content":"Olá"}
data: {"type":"delta","content":"! Tudo"}
data: {"type":"delta","content":" bem por aqui."}
data: {"type":"done","provider":"anthropic","model":"claude-3-5-haiku-latest","usage":{"inputTokens":8,"outputTokens":12}}
```

Se todos os providers falharem **antes** do primeiro chunk, retorna `502` JSON normal.  
Se um provider falhar **após** o primeiro chunk, o evento final será `{"type":"error","error":"Stream failed"}`.

---

## Configuração

Crie o arquivo `.secrets/.env.local` (ignorado pelo git):

```env
PORT=3333
AUTH_PASSWORD=sua-senha-aqui

# Ordem de fallback (padrão se não definido)
AI_PROVIDER_ORDER=openai,anthropic,gemini

# Timeouts e circuit breaker
AI_PROVIDER_TIMEOUT_MS=30000
AI_PROVIDER_SLOW_MS=10000
AI_PROVIDER_FAILURE_THRESHOLD=2
AI_PROVIDER_COOLDOWN_MS=60000

# Rate limit (por senha/cliente)
RATE_LIMIT_MAX_REQUESTS=60
RATE_LIMIT_WINDOW_MS=60000

# OpenAI
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini

# Anthropic
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-3-5-haiku-latest

# Google Gemini
GOOGLE_GENERATIVE_AI_API_KEY=AIza...
GEMINI_MODEL=gemini-1.5-flash
```

Providers sem `API_KEY` definida são automaticamente ignorados no fallback.

---

## Quick Start

```bash
# 1. Clone
git clone https://github.com/fasterdrible-lab/second-brain-ai-api.git
cd second-brain-ai-api

# 2. Configure as chaves
cp .secrets/.env.local.example .secrets/.env.local  # edite com suas chaves

# 3. Rode (sem npm install — zero dependências)
cd apps/api
npm run start:local

# 4. Teste
curl http://localhost:3333/health
```

---

## Rodando os testes

```bash
cd apps/api
npm test
```

**27 testes** cobrindo: SSE parser, fallback do router, circuit breaker, rate limiter, logger, endpoints HTTP (incluindo streaming).

---

## Logs de tentativas

Cada chamada grava uma linha em `apps/api/logs/attempts.ndjson`:

```jsonl
{"ts":"2026-06-21T10:00:00Z","requestId":"abc123","provider":"anthropic","model":"claude-3-5-haiku-latest","status":"success","latencyMs":843,"inputTokens":42,"outputTokens":120}
{"ts":"2026-06-21T10:00:05Z","requestId":"abc124","provider":"openai","status":"failed","latencyMs":30001,"error":"AbortError"}
```

O diretório `logs/` é criado automaticamente e está no `.gitignore`.

---

## Estrutura do projeto

```
SECON BRAIN/
├── apps/
│   └── api/
│       ├── package.json          — scripts: start, start:local, test
│       ├── src/
│       │   ├── index.js          — entry point
│       │   ├── server.js         — HTTP server, rotas, auth, rate limit, streaming
│       │   ├── providerRouter.js — fallback chain (chat + streamChat)
│       │   ├── providerCircuitBreaker.js
│       │   ├── logger.js         — NDJSON logger (fire-and-forget)
│       │   ├── rateLimiter.js    — fixed window em memória
│       │   ├── sseParser.js      — parser de data: lines (Web ReadableStream)
│       │   ├── config.js         — env vars e defaults
│       │   ├── http.js           — postJson, isRetryableError
│       │   └── providers/
│       │       ├── openaiProvider.js    — chat + streamChat
│       │       ├── anthropicProvider.js — chat + streamChat
│       │       └── geminiProvider.js    — chat + streamChat
│       ├── test/
│       │   ├── providerRouter.test.js
│       │   ├── server.test.js
│       │   ├── logger.test.js
│       │   ├── rateLimiter.test.js
│       │   └── sseParser.test.js
│       └── logs/                 — gerado em runtime, no .gitignore
├── docs/
│   ├── ARCHITECTURE.md
│   ├── CURRENT_STATE.md
│   ├── TASKS.md
│   └── SPEC-AI-PROVIDER-FALLBACK.md
├── CHANGELOG.md
└── README.md
```

---

## Decisões de design

**Zero dependências npm** — o Node.js >= 20 tem tudo que precisamos: `node:http`, `node:crypto`, `node:fs/promises`, `node:path`, `node:test`, `fetch` global. Sem bundler, sem framework, sem lock-in.

**NDJSON em vez de banco** — logging append-only a arquivo é suficiente para rastreabilidade de custo pessoal. Queryável com `grep` ou `jq`. Sem overhead de infraestrutura.

**Fixed window rate limit em memória** — o estado reinicia com o processo, o que é aceitável para uso pessoal. Suficiente para prevenir saturação acidental dos providers.

**Streaming com peek no primeiro chunk** — o router só comete com um provider depois de receber o primeiro token. Fallback é possível antes disso; após o primeiro token, o stream está comprometido e erros geram um evento `{"type":"error"}` em vez de troca de provider.

---

## Licença

Uso pessoal. Sem licença formal.
