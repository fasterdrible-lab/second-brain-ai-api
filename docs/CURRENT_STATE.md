# CURRENT STATE — Second Brain AI API

**Data:** 2026-06-22
**Versão:** 0.6.0
**Branch:** main

---

## O que este projeto faz

Vault Obsidian pessoal (Second Brain) com uma API backend que roteia chamadas de IA entre múltiplos provedores (OpenAI, Anthropic, Gemini) com fallback automático e circuit breaker.

Nenhum cliente (Obsidian, MCP, scripts) acessa chaves diretamente — tudo passa pela API.

---

## Stack

| Camada | Tecnologia |
|--------|-----------|
| Vault | Obsidian (Markdown) |
| Backend | Node.js >= 20, zero dependências npm |
| HTTP | `node:http` nativo |
| Testes | `node:test` nativo |
| Providers | OpenAI, Anthropic, Gemini via `fetch` nativo |
| Segredos | `.secrets/.env.local` (fora do git) |
| Banco | Não implementado (MySQL mencionado no config, fora de escopo atual) |

---

## Estrutura principal

```
SECON BRAIN/
├── apps/
│   └── api/
│       ├── package.json          — scripts: start, start:local, test
│       ├── src/
│       │   ├── index.js          — entry point
│       │   ├── server.js         — HTTP server, rotas, auth, rate limit, streaming
│       │   ├── providerRouter.js — fallback logic, retry chain, stream
│       │   ├── providerCircuitBreaker.js — estado por provedor, cooldown
│       │   ├── logger.js         — NDJSON file logger (fire-and-forget)
│       │   ├── rateLimiter.js    — fixed window rate limit em memória
│       │   ├── sseParser.js      — parser de linhas data: de ReadableStream
│       │   ├── config.js         — env vars, defaults
│       │   ├── http.js           — isRetryableError
│       │   └── providers/
│       │       ├── anthropicProvider.js  — chat + streamChat
│       │       ├── geminiProvider.js     — chat + streamChat
│       │       └── openaiProvider.js     — chat + streamChat
│       ├── logs/                 — gerado em runtime, no git
│       │   └── attempts.ndjson
│       └── test/
│           ├── providerRouter.test.js
│           ├── server.test.js
│           ├── logger.test.js
│           ├── rateLimiter.test.js
│           └── sseParser.test.js
├── docs/
│   ├── SPEC-AI-PROVIDER-FALLBACK.md
│   ├── TASKS-AI-PROVIDER-FALLBACK.md
│   ├── CURRENT_STATE.md          — este arquivo
│   ├── TASKS.md
│   └── ARCHITECTURE.md
├── 00-INBOX/ … 09-DASHBOARDS/    — vault Obsidian
└── START-HERE.md
```

---

## Endpoints implementados

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/health` | não | Status do serviço e provedores configurados |
| GET | `/api/ai/providers` | sim | Estado operacional (circuit breaker) dos provedores |
| POST | `/api/ai/chat` | sim | Envia mensagens, recebe resposta normalizada com fallback |
| POST | `/api/ai/chat/stream` | sim | Streaming SSE com fallback antes do primeiro chunk |
| GET | `/api/ai/logs/stats` | sim | Agrega logs de tentativas por provider/model; `?window=1h\|24h\|7d\|30d\|all` |

Auth: header `x-api-password` com valor de `AUTH_PASSWORD`.

---

## Funcionalidades implementadas

- [x] Issue 1 — Backend mínimo de fallback entre providers (OpenAI → Anthropic → Gemini)
- [x] Issue 2 — Circuit breaker por provider: cooldown após N falhas, penalidade por resposta lenta
- [x] Issue 3 — Logging de tentativas em NDJSON (provider, status, latência, tokens, requestId)
- [x] Issue 4 — Rate limit por cliente: fixed window em memória, 429 + Retry-After + X-RateLimit-*
- [x] Issue 5 — Streaming SSE: `/api/ai/chat/stream`, fallback antes do primeiro chunk, 3 providers
- [x] Issue 6 — Dashboard de custos: `GET /api/ai/logs/stats?window=`, agrega NDJSON por provider/model/janela
- [x] Issue 7 — Autenticação multiusuário: `AUTH_CLIENTS=id:senha,...`, rate limit e logs por identidade de cliente
- [x] Ordem de providers configurável via `AI_PROVIDER_ORDER`
- [x] Override de ordem por request (`body.providerOrder`)
- [x] Auth por senha (`x-api-password`)
- [x] Payload máximo 1MB
- [x] Timeout configurável por provider
- [x] Testes unitários (node:test) para router, server, logger e rate limiter

---

## Funcionalidades pendentes

- [ ] Deploy (CI/CD definido para SFTP segundo commits históricos)
- [ ] Frontend / dashboard de visualização (fora de escopo da API atual)

---

## Riscos encontrados

| Risco | Detalhe |
|-------|---------|
| Estado em memória | Circuit breaker perde estado ao reiniciar — sem persistência |
| Sem rate limit | Qualquer cliente com a senha pode saturar os providers |
| Sem logging persistente | Não há rastreabilidade de custo ou erros após restart |
| `client_secret_*.json` no root | Arquivo de credencial Google visível — verificar se está no `.gitignore` |
| Modelo Gemini desatualizado | Config usa `gemini-1.5-flash`; modelo pode ter sido descontinuado |

---

## Variáveis de ambiente esperadas

```
PORT=3333
AUTH_PASSWORD=...            # cliente único (retrocompatível)
AUTH_CLIENTS=obs:senha1,mcp:senha2  # multiusuário — substitui AUTH_PASSWORD
AI_PROVIDER_ORDER=openai,anthropic,gemini
AI_PROVIDER_TIMEOUT_MS=30000
AI_PROVIDER_SLOW_MS=10000
AI_PROVIDER_FAILURE_THRESHOLD=2
AI_PROVIDER_COOLDOWN_MS=60000
OPENAI_API_KEY=...
OPENAI_MODEL=gpt-4o-mini
ANTHROPIC_API_KEY=...
ANTHROPIC_MODEL=claude-3-5-haiku-latest
GOOGLE_GENERATIVE_AI_API_KEY=...
GEMINI_MODEL=gemini-1.5-flash
```

Arquivo local: `.secrets/.env.local`
Rodar: `cd apps/api && npm.cmd run start:local`
