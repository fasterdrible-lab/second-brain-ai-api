# ARCHITECTURE — Second Brain AI API

**Atualizado:** 2026-06-02

---

## Visão geral

```
Cliente (Obsidian / MCP / script)
         │
         │  POST /api/ai/chat  { messages, providerOrder? }
         ▼
┌─────────────────────────────────────────┐
│              server.js                  │
│   - Parse HTTP nativo (node:http)       │
│   - Valida auth (x-api-password)        │
│   - Valida payload (validateMessages)   │
│   - Limita body a 1MB                   │
└────────────────┬────────────────────────┘
                 │
                 ▼
┌─────────────────────────────────────────┐
│           providerRouter.js             │
│   - Percorre ordem de providers         │
│   - Pula providers sem API key          │
│   - Consulta circuit breaker            │
│   - Timeout por provider (AbortSignal)  │
│   - Registra sucesso/falha no breaker   │
│   - Para na 1ª resposta bem-sucedida    │
│   - Lança ProviderRouterError se todos  │
│     falharem                            │
└──────┬──────────────────────────────────┘
       │
       ├──▶ anthropicProvider.js  (Anthropic Messages API)
       ├──▶ openaiProvider.js     (OpenAI Chat Completions)
       └──▶ geminiProvider.js     (Google Gemini generateContent)

┌─────────────────────────────────────────┐
│        providerCircuitBreaker.js        │
│   - Estado em Map por provider          │
│   - failureCount / cooldown / slowMs    │
│   - getSkip() → pula se em cooldown     │
│   - recordSuccess() → limpa / penaliza  │
│   - recordFailure() → abre circuit      │
│   - getStatus() → exposto em /providers │
└─────────────────────────────────────────┘
```

---

## Fluxo de uma requisição

1. `POST /api/ai/chat` chega ao `server.js`
2. Auth verificada via `x-api-password`
3. Body lido e validado (array de `{role, content}`)
4. `providerRouter.chat()` é chamado
5. Router percorre `providerOrder` (env ou request)
6. Para cada provider:
   - Sem API key → skipped
   - Circuit aberto → skipped
   - Timeout criado via `AbortController`
   - `provider.chat()` chamado
   - Sucesso → retorna resultado + attempts
   - Falha retryable → próximo provider + atualiza circuit
   - Falha não retryable → lança imediatamente
7. Se esgotou todos → `ProviderRouterError` → HTTP 502

---

## Arquivos críticos (alterar com cuidado)

| Arquivo | Motivo |
|---------|--------|
| `apps/api/src/providerCircuitBreaker.js` | Lógica de estado dos providers — quebrar muda comportamento de failover em produção |
| `apps/api/src/providerRouter.js` | Núcleo do fallback — qualquer mudança na cadeia de retry afeta todos os clientes |
| `apps/api/src/http.js` | `isRetryableError` determina se um erro ativa fallback ou interrompe o fluxo |
| `apps/api/src/config.js` | Valores padrão usados em produção se env vars não estiverem definidas |

---

## Arquivos seguros para modificar

- `apps/api/src/providers/*.js` — cada provider é isolado, mudanças não afetam os outros
- `apps/api/src/server.js` — rotas podem ser adicionadas sem afetar lógica existente
- `docs/*` — documentação
- Vault Obsidian (`00-INBOX` … `09-DASHBOARDS`) — arquivos Markdown sem dependências de código

---

## Convenções

- Zero dependências npm — usar apenas APIs nativas do Node.js >= 20
- Funções puras onde possível (config, circuit breaker aceitam `now` injetável para testes)
- Sem ORM, sem framework HTTP — `node:http` direto
- Secrets apenas em variáveis de ambiente, nunca em código
- Resposta de erro nunca expõe chave, token ou stack trace completo
