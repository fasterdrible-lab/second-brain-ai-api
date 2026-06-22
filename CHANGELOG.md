# CHANGELOG — Second Brain AI API

---

## [0.6.0] — 2026-06-22

### Adicionado — Issue 7: Autenticação multiusuário

- `apps/api/src/config.js` — `parseClients(env)` exportada
  - `AUTH_CLIENTS=obsidian:senha1,mcp:senha2` → `Map<password, clientId>`
  - Fallback para `AUTH_PASSWORD` → clientId `"default"` (retrocompatível)
  - Senhas com `:` permitidas (somente o primeiro `:` é delimitador)
- `apps/api/src/server.js` — `requireAuth(request, clients)` usa o Map; retorna `{ ok, clientId }`
  - Rate limit agora é isolado por `clientId` (não mais pela senha bruta)
  - `clientId` propagado para `providerRouter.chat()` e `providerRouter.streamChat()`
- `apps/api/src/providerRouter.js` — `clientId` incluído em todos os `logAttempt` (skipped, success, failed, stream\_start)
- `apps/api/test/config.test.js` — 7 testes unitários do `parseClients`
- `apps/api/test/server.test.js` — 3 testes de integração HTTP: autenticação com múltiplos clientes, 401 para senha inválida, isolamento do rate limit por identidade

---

## [0.5.0] — 2026-06-22

### Adicionado — Issue 6: Dashboard de custos (query nos logs NDJSON)

- `apps/api/src/logReader.js` — lê `attempts.ndjson` linha a linha via `node:readline` e agrega estatísticas de uso
  - Janelas de tempo configuráveis: `1h`, `24h`, `7d`, `30d`, `all` (padrão: `24h`)
  - Agrega por provider: `requests`, `successes`, `errors`, `skipped`, `inputTokens`, `outputTokens`, `avgLatencyMs`
  - Agrega por modelo: contagem de requisições
  - Totais globais: `requests`, `successes`, `errors`, `inputTokens`, `outputTokens`
  - Retorna estatísticas vazias quando o arquivo de log ainda não existe
- `apps/api/src/server.js` — endpoint `GET /api/ai/logs/stats`
  - Auth (`x-api-password`) e rate limit aplicados
  - Query param `?window=` com validação (400 para valores inválidos)
  - Resposta: `{ requestId, window, since, providers, models, totals }`
- `apps/api/test/logReader.test.js` — 8 testes unitários com `node:test`
  - Arquivo ausente, agregação multi-provider, filtragem temporal, `window=all`, skipped, stream_start, success_slow, avgLatencyMs

---

## [0.4.0] — 2026-06-21

### Adicionado — Issue 5: Streaming de resposta (SSE)

- `apps/api/src/sseParser.js` — parser de linhas `data:` de Web ReadableStream (zero deps, Node >= 18)
- `apps/api/src/providers/*Provider.js` — método `streamChat({ messages, signal })` adicionado aos três providers
  - **OpenAI** — `stream: true` + `stream_options.include_usage: true`; extrai `choices[0].delta.content`
  - **Anthropic** — `stream: true`; extrai `content_block_delta` e `message_delta` para tokens
  - **Gemini** — URL `streamGenerateContent?alt=sse`; extrai `candidates[0].content.parts`
- `apps/api/src/providerRouter.js` — método `streamChat()`: tenta cada provider, peek no primeiro chunk para decidir fallback, retorna `{ provider, model, attempts, stream }` quando commitado
- `apps/api/src/server.js` — endpoint `POST /api/ai/chat/stream`
  - Auth + rate limit aplicados antes de iniciar o stream
  - Headers: `content-type: text/event-stream`, `x-provider`, `x-request-id`
  - Eventos normalizados: `{"type":"delta","content":"..."}`, `{"type":"done",...}`, `{"type":"error",...}`
  - 502 JSON se todos os providers falharem antes do primeiro chunk
- `apps/api/test/sseParser.test.js` — 5 testes unitários do parser + 2 de integração HTTP

---

## [0.3.0] — 2026-06-21

### Adicionado — Issue 4: Rate limit por cliente

- `apps/api/src/rateLimiter.js` — fixed window rate limiter em memória (zero deps)
  - Estado isolado por `clientId` (senha do cliente)
  - `now` injetável para testes determinísticos
- `apps/api/src/config.js` — novas variáveis: `RATE_LIMIT_MAX_REQUESTS` (padrão: 60) e `RATE_LIMIT_WINDOW_MS` (padrão: 60 000 ms)
- `apps/api/src/server.js` — rate limit aplicado após auth em `/api/ai/chat` e `/api/ai/providers`
  - 429 com body `{ error, requestId, retryAfter }`
  - Headers: `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`
- `apps/api/test/rateLimiter.test.js` — 5 testes unitários + 1 de integração HTTP

---

## [0.2.0] — 2026-06-21

### Adicionado — Issue 3: Logging de tentativas

- `apps/api/src/logger.js` — NDJSON file logger (zero dependências npm)
  - Cada tentativa do router gera uma linha JSON em `apps/api/logs/attempts.ndjson`
  - Campos: `ts`, `requestId`, `provider`, `model`, `status`, `latencyMs`, `inputTokens`, `outputTokens`, `error`
  - Prompts não armazenados
  - Diretório criado automaticamente na primeira escrita
  - Escrita fire-and-forget (não bloqueia a requisição)
- `apps/api/src/providerRouter.js` — integração com logger
  - `createProviderRouter` aceita parâmetro opcional `logger`
  - `router.chat()` aceita parâmetro opcional `requestId`
  - Registra sucesso, sucesso lento, falha e skips
- `apps/api/src/server.js` — cria logger e o injeta no router; passa `requestId` ao `router.chat()`
- `apps/api/test/logger.test.js` — 3 testes unitários com `node:test`
- `apps/api/.gitignore` — exclui `logs/` do controle de versão

---

## [0.1.0] — 2026-06-02

### Adicionado — Issue 1: Backend mínimo de fallback

- Endpoints `/health`, `/api/ai/chat`, `/api/ai/providers`
- Fallback chain entre providers configuráveis (OpenAI → Anthropic → Gemini)
- Auth por senha via header `x-api-password`
- Payload máximo 1MB, timeout configurável por provider
- Zero dependências npm

### Adicionado — Issue 2: Circuit breaker por provider

- Estado em memória por provider (failureCount, cooldown, slowResponses)
- Cooldown automático após `AI_PROVIDER_FAILURE_THRESHOLD` falhas
- Penalidade por resposta lenta (`AI_PROVIDER_SLOW_MS`)
- `GET /api/ai/providers` expõe estado operacional
- Testes unitários com node:test
