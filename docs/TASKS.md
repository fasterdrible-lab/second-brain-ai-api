# TASKS — Second Brain AI API

**Atualizado:** 2026-06-22 (quinta atualização)

---

## Concluído

### Issue 1 — Backend mínimo de fallback
- Endpoints `/health`, `/api/ai/chat`, `/api/ai/providers`
- Fallback chain entre providers configuráveis
- Auth por senha via header `x-api-password`
- Sem dependências npm

### Issue 2 — Circuit breaker por provider
- Estado em memória por provider (failureCount, cooldown, slowResponses)
- Cooldown automático após `AI_PROVIDER_FAILURE_THRESHOLD` falhas
- Penalidade por resposta lenta (`AI_PROVIDER_SLOW_MS`)
- `GET /api/ai/providers` expõe estado operacional
- Testes unitários com node:test

### Issue 3 — Logging de tentativas e custos
- NDJSON file logger em `apps/api/logs/attempts.ndjson` (zero deps)
- Registra cada tentativa do router: provider, status, latencyMs, tokens, model, requestId
- Prompts não armazenados
- Diretório criado automaticamente na primeira escrita
- Escrita fire-and-forget (não bloqueia requisições)
- Testes unitários com node:test

### Issue 4 — Rate limit por cliente
- Fixed window em memória, isolado por senha/cliente
- `RATE_LIMIT_MAX_REQUESTS` (padrão: 60) e `RATE_LIMIT_WINDOW_MS` (padrão: 60000 ms)
- Retorna 429 com `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`
- Aplicado em todos os endpoints autenticados (`/api/ai/chat`, `/api/ai/providers`)
- Testes unitários e de integração com node:test

---

### Issue 5 — Streaming de resposta
- Endpoint `POST /api/ai/chat/stream` com SSE (`text/event-stream`)
- `sseParser.js` — parser genérico de linhas `data:` de ReadableStream
- `streamChat()` adicionado a todos os providers (OpenAI, Anthropic, Gemini)
- Fallback entre providers apenas antes do primeiro chunk ser enviado
- Eventos normalizados: `{type:"delta",content}`, `{type:"done",...}`, `{type:"error",...}`
- Timeout mantido ativo durante o stream; limpo no finally do generator
- Testes unitários (SSE parser) e de integração HTTP com node:test

### Issue 6 — Dashboard de custos
- `apps/api/src/logReader.js` — lê NDJSON via readline, agrega por provider/model/janela
- `GET /api/ai/logs/stats?window=1h|24h|7d|30d|all` com auth + rate limit
- 8 testes unitários com node:test

---

### Issue 7 — Autenticação multiusuário
- `config.js` — `parseClients(env)`: `AUTH_CLIENTS=id:senha,...` → `Map<password, clientId>`; fallback para `AUTH_PASSWORD` (retrocompatível)
- `server.js` — `requireAuth` usa Map; rate limit isolado por `clientId`; `clientId` propagado ao router
- `providerRouter.js` — `clientId` incluído em todos os `logAttempt`
- 7 testes unitários de config + 3 testes de integração HTTP

## Pendente

## Próxima tarefa recomendada

**Todas as Issues planejadas estão concluídas.** Único passo restante:
- Deploy (SFTP/CI, mencionado em commits históricos)

---

## Backlog / fora de escopo atual

- Frontend / dashboard de custos
- Autenticação multiusuário
- Deploy automatizado (CI/CD)
- Integração MCP direta
