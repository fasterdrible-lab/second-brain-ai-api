# START HERE — Second Brain

Bem-vindo ao seu **Second Brain** com IA.

---

## Como usar este vault

### 1. Capturar
- Ideias, artigos, vídeos → `00-INBOX`
- Web Clipper → `01-RAW/clippings`
- PDFs → `01-RAW/pdfs`

### 2. Processar (com IA)
Abra o Claude e peça:
> *"Transforme o conteúdo de `01-RAW/[nome]` em conceitos wiki"*

A IA escreve em `08-IA/staging` → você revisa → move para `02-WIKI`

### 3. Recuperar
- [[09-DASHBOARDS/HOME]] — visão geral do vault
- Graph View — conexões entre conceitos
- Dataview — queries dinâmicas

---

## Plugins para instalar no Obsidian

Vá em **Settings → Community Plugins → Turn off Safe Mode → Browse**

| Plugin | Para que serve |
|--------|---------------|
| **Dataview** | Queries dinâmicas (já configurado) |
| **Templater** | Templates automáticos (pasta `07-TEMPLATES`) |
| **QuickAdd** | Captura rápida pelo teclado |
| **Obsidian Git** | Backup automático no GitHub |
| **Excalidraw** | Diagramas e arquiteturas visuais |

---

## MCP com Claude Desktop

O arquivo de configuração MCP já está em:
`%APPDATA%\Claude\claude_desktop_config.json`

Para ativar:
1. Instale o **Node.js** (se não tiver): https://nodejs.org
2. Instale o **Claude Desktop**: https://claude.ai/download
3. Reinicie o Claude Desktop
4. Peça ao Claude: *"Leia minhas notas sobre [tema]"*

---

## Estrutura do vault

```
Second-Brain/
├── 00-INBOX/          ← captura rápida
├── 01-RAW/            ← conteúdo bruto
├── 02-WIKI/           ← conhecimento refinado
├── 03-PROJETOS/       ← apps, sistemas, produtos
├── 04-SISTEMAS/       ← arquiteturas técnicas
├── 05-AREAS/          ← áreas de vida/trabalho
├── 06-REFERENCIAS/    ← fontes e materiais
├── 07-TEMPLATES/      ← templates prontos
├── 08-IA/staging/     ← IA escreve aqui (revisar!)
└── 09-DASHBOARDS/     ← HOME e painéis
```

---

## Templates disponíveis

- [[07-TEMPLATES/CONCEITO]] — para capturar conceitos técnicos
- [[07-TEMPLATES/PROJETO]] — para novos projetos
- [[07-TEMPLATES/SISTEMA]] — para arquiteturas de sistemas
- [[07-TEMPLATES/PROMPT]] — para salvar prompts úteis
- [[07-TEMPLATES/WEB-CLIPPER]] — template do Web Clipper

---

> **Regra de ouro:** Tudo que entrar precisa virar resumo, insight, framework ou decisão.
> Obsidian não é cemitério digital — é laboratório de conhecimento.
