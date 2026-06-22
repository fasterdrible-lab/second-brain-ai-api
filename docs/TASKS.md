# TASKS — Second Brain AI API

**Atualizado:** 2026-06-21 (terceira atualização)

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

## Pendente

### Issue 5 — Streaming de resposta
- Endpoint separado para streaming (ex.: `/api/ai/chat/stream`)
- Normalizar streaming por provider (SSE ou chunks)
- Fallback apenas antes do início do stream
- **Pré-requisito:** testar comportamento de cada SDK provider com streaming

---

## Próxima tarefa recomendada

**Todas as Issues core estão concluídas.** Próximos passos sugeridos:
- Deploy (SFTP/CI, mencionado em commits históricos)
- Dashboard de custos (query nos logs NDJSON)
- Autenticação multiusuário (múltiplas senhas com identidades distintas)

---

## Backlog / fora de escopo atual

- Frontend / dashboard de custos
- Autenticação multiusuário
- Deploy automatizado (CI/CD)
- Integração MCP direta
