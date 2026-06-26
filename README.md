# ChatGraph

<p align="center">
  <img src="figures/demo1-1.jpeg" width="700" alt="ChatGraph main interface" />
</p>
<p align="center">
  <img src="figures/demo1-2.jpeg" width="700" alt="Branching into parallel paths" />
</p>
<p align="center">
  <img src="figures/demo1-3.jpeg" width="700" alt="Merging branches and navigating the tree" />
</p>

---

## Why ChatGraph?

When brainstorming with AI or learning through conversation, your train of thought rarely follows a single straight line — you explore alternatives, revisit assumptions, and pursue parallel ideas. But today's chat clients are built around **linear** conversations: every reply extends a single chain, and there's no way to branch off, compare, or recombine different paths.

This leads to real problems:

- **Context pollution** — tangents and dead ends clutter the conversation, confusing the model.
- **Token waste** — irrelevant history gets sent with every request, burning through your quota.
- **Lost alternatives** — once you go down one path, the other interesting direction is gone unless you start over.

ChatGraph lets you manage your thinking the way it naturally works — **as a graph**. Fork a conversation at any point to explore a new direction. Switch between branches instantly. Merge insights from multiple paths back together. All while keeping each branch's context clean and isolated.

---

## Quick Start

### Prerequisites

- **Node.js** 20+
- **Ollama** (only required for PDF memory retrieval — [install guide](https://ollama.com/download))

### 1. Environment Setup

Copy the example env file and fill in your API keys:

```bash
cp .env.example .env
```

Edit `.env` — you'll need at least one LLM provider key:

| Key                    | Purpose               | Get it at                           |
| ---------------------- | --------------------- | ----------------------------------- |
| `OPENROUTER_API_KEY` | OpenRouter LLM access | [openrouter.ai](https://openrouter.ai) |
| `LINGYA_API_KEY`     | LingyaAI LLM access   | [lingyaai.cn](https://api.lingyaai.cn) |
| `TAVILY_API_KEY`     | Web search (optional) | [tavily.com](https://tavily.com)       |

If you're behind a proxy (e.g. in regions where OpenRouter/Tavily is not directly reachable), set it in `.env`:

```bash
HTTPS_PROXY=http://127.0.0.1:xxxx   # your proxy address
```

The backend uses this proxy for all outbound LLM and web-search requests via `undici`'s `EnvHttpProxyAgent`.

### 2. Configuration

ChatGraph uses a root-level `config.json` for all runtime settings. `npm run setup` auto-creates it with sensible defaults. Key sections:

| Section                | Key settings                                 | What it controls                                                        |
| ---------------------- | -------------------------------------------- | ----------------------------------------------------------------------- |
| `llm`                | `defaultProvider`, `defaultModel`        | Default provider/model for new chats                                    |
| `context`            | `lastNMessages`, `maxParentNodes`        | How much history is sent to the LLM (see[Context Window](#context-window)) |
| `webSearch`          | `enabled`, `maxResults`, `searchDepth` | Web search behavior and Tavily settings                                 |
| `memory.externalPdf` | `retrieval.*`, `firstTurnFulltext.*`     | PDF chunk retrieval, embedding model, budget limits                     |
| `server`             | `port`                                     | Backend port (default`3001`)                                          |

You can edit `config.json` directly — changes take effect on next backend restart.

### 3. Install & Run

```bash
npm run setup   # one-time: install deps, run migrations, warm up Ollama
npm run dev     # start dev servers
```

Open **http://localhost:5173** and start chatting.

> `npm run setup` is only needed once (or after dependency/config changes). If Ollama isn't running yet, setup still completes — run `npm --prefix server run warmup:ollama` later when ready.

### 4. Ollama (for PDF Retrieval)

If you plan to use PDF attachments with embedding-based retrieval:

```bash
ollama serve          # terminal 1: start Ollama
ollama pull bge-m3    # terminal 2: pull embedding model
```

See [ollama.com](https://ollama.com) for installation. No Ollama needed if you don't use PDFs.

---

## How to Use

### Managing Chats

- **New Chat** — click the `+` button to create a fresh conversation with its own independent branch tree and memory space.
- **Switch Chat** — use the chat switcher dropdown. All chat data is preserved when switching — nothing is deleted.
- **Chat Names** — provide a custom name when creating, or leave it blank for auto-generated names (`chat-YYYYMMDD-HHmm`).

### The Branch Tree

ChatGraph's core is a visual **logic tree** rendered alongside your chat:

- **Left panel** — chat messages and controls.
- **Right panel** — interactive tree graph (React Flow). Each circle node represents an assistant reply; solid lines connect nodes within the same branch.

**Tree interactions:**

- Click a node to jump to that message in the chat panel.
- Clicking a node in a different branch automatically switches you to that branch.
- Toolbar actions: `Fit View`, `Center Active`, `Show/Hide Labels`.
- Drag nodes to rearrange — positions are saved and restored on refresh.

### Fork — Branch Off a New Direction

Want to explore an alternative without losing your current progress? **Fork** creates a new branch from any point in the conversation.

1. *(Optional)* Click a node in the tree to set the fork anchor — the new branch will inherit context up to that point.
2. Click **Fork** (or use the branch panel). If no node is selected, it forks from the latest assistant reply.
3. The new branch gets its own isolated context — parent messages after the fork point are **not** visible in the child branch, keeping things clean.

### Switch — Navigate Between Branches

Use the **segment switcher** in the branch panel, or simply **click a node** in a different branch on the tree. You'll instantly see that branch's messages and context.

### Merge — Combine Insights from Multiple Branches

Merge lets you create a new branch that draws from two or more parent branches:

1. Click **Merge branch** in the branch panel.
2. Select 2+ parent branches and give the new merge branch a name.
3. Optionally choose a specific **anchor node** for each parent — the merge branch inherits context up to that anchor.
4. Parent branches remain unchanged. The merge branch stores **frozen anchors**, so later edits to parents don't affect the merged context.

### Branch Management

- **Rename** — update a branch's label (visible in both the branch panel and tree).
- **Delete** — remove a branch and all its descendants. The root branch is protected and cannot be deleted. After deletion, the active segment falls back to the nearest safe parent.

### Model Selection

- **Provider** — choose between `openrouter` and `lingya`.
- **Model** — enter any model ID supported by your provider.
- Changing provider/model only affects subsequent replies; existing history stays unchanged.

### Thinking Mode

Toggle **Thinking** before sending a message to enable extended reasoning. The UI shows a collapsible thinking preview under assistant replies. If the model doesn't support thinking, the backend auto-retries without it and shows a notice.

### Streaming & Stop

Responses stream in real-time by default. Click **Stop** to abort generation — stopped outputs are not saved to the branch or tree.

- `Enter` to send, `Shift+Enter` for a new line.
- Each user message has a copy icon to append it to the composer.

---

## Memory & Information Management

Each chat has an **independent memory space**. Branches within a chat inherit parent context up to the fork anchor, but remain isolated beyond that point.

### Context Window

ChatGraph controls how much conversation history is sent to the LLM on each request. This keeps prompts focused and avoids wasting tokens on irrelevant turns.

- `config.json > context.lastNMessages` — how many recent messages to include per parent segment (default: 2).
- `config.json > context.maxParentNodes` — how many user+assistant pairs from the current segment are injected (default: 6). Older messages and their attachments are excluded.
- Attachments outside the window are excluded from both model input and retrieval results.

On the tree graph, the **yellow dashed line** flowing across nodes visually marks the boundary of the current context window — nodes inside the line are included in the LLM's prompt, nodes outside are not.

### Web Search

Toggle **Web Search** before sending a message to let the LLM search the web for up-to-date information.

- The LLM decides whether a search is needed — it's not forced on every message.
- Search is powered by [Tavily API](https://tavily.com) (free tier: 1,000 searches/month).
- Works with any provider that supports function/tool calling.
- Search results are persisted and restored across refreshes.
- Configurable in `config.json > webSearch` (max results, search depth, domain filters, etc.).

### Image Attachments

- Upload images (PNG, JPEG, WEBP) directly in the chat composer.
- Up to 4 images per message, max 8 MB each.
- Images are injected into the model input for multimodal responses.
- Stored server-side and linked to the message/branch context.

### PDF Attachments & Retrieval

Upload PDFs to build a persistent, searchable knowledge base within your chat:

- **Upload** — PDF files are parsed into chunks and stored as tagged external memory in SQLite.
- **Doc-first retrieval** — when you ask a question, the system first identifies relevant documents, then retrieves specific chunks within them.
- **Hybrid search** — combines keyword matching + embedding similarity (Ollama `bge-m3` by default), with reranking and budget clipping.
- **First-turn fulltext** — optionally inject the full text of newly uploaded PDFs on the first turn (skipped if it exceeds the token window).
- Dialogue memory and PDF memory are kept separate with explicit tags in the prompt.

**Retrieval config** is in `config.json > memory.externalPdf`:

- Embedding model and endpoint (`retrieval.embedding.model`, `.baseUrl`)
- Budget clipping limits (`retrieval.budget`)
- Doc-first controls (`retrieval.docFirst`)
- First-turn fulltext settings (`firstTurnFulltext`)

---

<details>
<summary><strong>Troubleshooting</strong></summary>

**Port already in use (3001 or 5173):**

Windows:

```powershell
Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object OwningProcess
Stop-Process -Id <PID> -Force
```

macOS/Linux:

```bash
lsof -i :3001
kill -9 <PID>
```

**Ollama errors:**

- `ollama: command not found` — install Ollama or reopen terminal after install.
- `fetch failed` during warmup — make sure `ollama serve` is running.
- Model pull fails — check network and retry `ollama pull bge-m3`.

</details>

<details>
<summary><strong>API Reference</strong></summary>

| Endpoint                       | Method | Description                                                      |
| ------------------------------ | ------ | ---------------------------------------------------------------- |
| `/api/health`                | GET    | Backend health check                                             |
| `/api/chat`                  | POST   | Send message history to LLM provider                             |
| `/api/chats`                 | GET    | List chats and active chat                                       |
| `/api/chats`                 | POST   | Create chat (`{ name? }`)                                      |
| `/api/chats/switch`          | POST   | Switch active chat (`{ chatId }`)                              |
| `/api/segments`              | GET    | List all segments and active segment                             |
| `/api/segments/:id/messages` | GET    | List messages for a segment                                      |
| `/api/segments/:id/fork`     | POST   | Fork from parent segment (`{ label? }`)                        |
| `/api/segments/merge`        | POST   | Merge branches (`{ parentSegmentIds, label, parentAnchors? }`) |
| `/api/segments/switch`       | POST   | Switch active segment (`{ segmentId }`)                        |
| `/api/tree`                  | GET    | Tree graph for active chat                                       |

</details>

<details>
<summary><strong>Tech Stack</strong></summary>

- **Frontend**: React + React Flow + Vite
- **Backend**: Node.js + Express
- **Database**: SQLite (via better-sqlite3)
- **LLM Providers**: OpenRouter, LingyaAI (proxied via backend)
- **Embedding**: Ollama (bge-m3)
- **Web Search**: Tavily API

</details>

---

## Appendix: Installing Ollama

Ollama is only needed if you use PDF attachments with embedding-based retrieval. Skip this section if you don't need PDFs.

### 1. Install

Download and install from the official site:

- **Windows**: [ollama.com/download/windows](https://ollama.com/download/windows)
- **macOS**: [ollama.com/download/mac](https://ollama.com/download/mac)
- **Linux**:
  ```bash
  curl -fsSL https://ollama.com/install.sh | sh
  ```

After installation, open a **new terminal** and verify:

```bash
ollama --version
```

### 2. Start the Service

Run Ollama in a dedicated terminal (it occupies that terminal with logs):

```bash
ollama serve
```

Keep this terminal running while using ChatGraph PDF retrieval. Run all other commands in a separate terminal window/tab.

> On Windows, the GUI installer may also add Ollama to the system tray. You can use either `ollama serve` or the tray icon to start it.

### 3. Pull the Embedding Model

In another terminal, pull the default embedding model used by ChatGraph:

```bash
ollama pull bge-m3
```

Verify it's available:

```bash
ollama list
```

### 4. Stop Ollama

- **Terminal**: press `Ctrl + C` in the `ollama serve` terminal.
- **Windows system tray**: right-click the Ollama icon → `Quit`.

### 5. Common Issues

| Error | Cause | Fix |
|---|---|---|
| `ollama: command not found` | Not installed, or terminal not reopened | Install Ollama and open a new terminal |
| `fetch failed` during warmup | Ollama service not running | Run `ollama serve` in another terminal |
| Model pull fails | Network issue | Check connection and retry `ollama pull bge-m3` |

### 6. Change Embedding Model or Endpoint

Edit `config.json`:

- `memory.externalPdf.retrieval.embedding.model` — model name (default: `bge-m3`)
- `memory.externalPdf.retrieval.embedding.baseUrl` — Ollama endpoint (default: `http://127.0.0.1:11434`)

Then re-run:

```bash
npm run setup
```
