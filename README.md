# Sketchmind

An AI whiteboard for flowcharts, diagrams, mind maps and visual notes, built on
[Excalidraw](https://github.com/excalidraw/excalidraw).

Select part of the board (or nothing, for the whole board) and ask the AI to
**summarize** it, **explain the flow** or **find gaps**. Before anything goes to the AI,
Sketchmind turns your drawing into a graph of shapes, arrows, branches, loops and groups.
That way the AI reasons about the structure of your diagram, not just the loose text on it.

The board looks like a drafting mat. It comes in two themes, **Blueprint Blue** and
**Blueprint Black**. Rulers run along all four edges, there's a fine grid, and a title
block in the corner shows the board title, your name and the date. Each theme offers two
pen colours that contrast with it: white or black on blue, and blue or white on black.

> The name lives in one constant (`APP_NAME` in `packages/shared/src/constants.ts`), so
> it's easy to change.

## What's in Phase 1

- Full-screen Excalidraw canvas. The app opens on a fresh, empty Blueprint Blue board. It's saved to
  IndexedDB in your browser only once you draw something, and it autosaves after that. An untouched board
  is never saved.
- A **Boards** button in the top bar, beside **Notes**, that opens a modal over the current board, where you can create, rename, delete and
  open boards, or start from one of three sample boards.
- An AI side panel (a bottom sheet on phones) that shows what's in scope: "12 items selected" or "Whole board".
- A floating **✨ AI** button next to the current selection.
- **Summarize**: a one-line TL;DR plus 3 to 6 bullets.
- **Explain the flow**: a step-by-step walkthrough that follows the arrows, including branches and loops.
- **Find gaps**: instant code checks first (dangling arrows, orphans, decisions missing a branch, unlabeled
  decision paths, dead ends, loops with no exit), then deeper issues from the AI. Click an issue to select it
  and zoom to it on the canvas.
- **Turn into tasks**: a to-do list in working order, one section per frame, with open points under
  "To decide". **Add checklist to board** draws it with boxes you click to tick, which crosses the
  task out; ticks are saved and can be undone.
- **Export as document**: the board as a written page with headings, steps and open questions. Copy it or
  download it as a `.md` file named after the board. Notepad sticky notes are not sent to the AI.
- Answers stream in as Markdown. Node references like `n3` become chips that jump to that shape.
  **Copy** and **Insert on board** work on the answers (a document has **Download .md** instead).
- The server tries Gemini, then Groq, then OpenRouter (Ollama works for local development). It falls back
  automatically on errors, timeouts or rate limits; if a provider is slow to start (5 seconds by default) it
  also asks the next one and keeps whichever answers first, and it applies per-IP rate limits, input size limits and a
  short result cache.
- Settings: your name (shown in the title block), "I'm using this for…" (General, Student, Developer,
  Product / team), and a data and privacy note.

## Assistant chat (Phase 2)

- The AI panel has two tabs: **Actions** (the buttons above) and **Chat**.
- In Chat you can ask anything about the board. The question goes with the current selection, or the whole
  board when nothing is selected; the line above the input says which. Answers stream in, cite shapes as
  chips you can click, and can be copied or inserted on the board.
- Ask for a mind map ("make a mind map of photosynthesis", "turn this into a mind map") and it's drawn on the
  board, next to what's there, with its outline in the chat. Ask for a change and the new version is drawn beside
  the old one. The model writes the map as a `mindmap` code block in its answer, which the app reads and draws.
- Each board keeps its own conversation in IndexedDB, next to the board. Deleting a board deletes its chat,
  and **Clear chat** empties it.
- The server route is `POST /api/chat`. It uses the same provider chain, rate limits and size limits as
  `/api/ai`, sends the newest turns that fit in about 24,000 characters, and is not cached.

## Project layout

```
apps/web         React + Vite + Excalidraw frontend
apps/server      Hono API: AI proxy, provider chain, prompts, limits
packages/shared  Graph format, selectionToGraph, gap checks, zod schemas, SSE parser
```

## Setup

You need **Node 22.12+** and **pnpm 10** (`npm i -g pnpm`, or `corepack enable`).

```bash
pnpm install
cp apps/server/.env.example apps/server/.env   # then add at least one API key (see below)
pnpm dev                                       # web on http://localhost:5173, API on :8787
```

Without any key the app still works fully as a whiteboard. The instant gap checks work
too, and the AI buttons explain what to set up.

| Script        | What it does                                   |
| ------------- | ---------------------------------------------- |
| `pnpm dev`    | Runs web and server together, with live reload |
| `pnpm build`  | Type-checks and builds everything              |
| `pnpm test`   | Runs all unit tests (Vitest)                   |
| `pnpm lint`   | Runs ESLint and the Prettier check             |
| `pnpm format` | Formats everything with Prettier               |

## Getting free API keys

You only need one key to start. Add more for automatic fallback.

1. **Gemini (recommended, the default first choice).** Sign in at
   [Google AI Studio](https://aistudio.google.com/apikey) and click **Create API key**. Put it in
   `GEMINI_API_KEY`. Model names change often, so check the
   [models page](https://ai.google.dev/gemini-api/docs/models) and set `GEMINI_MODEL` (for example
   `gemini-3.8-flash`, or `gemini-3.5-flash-lite` for higher free limits).
2. **Groq.** Create a key at [console.groq.com/keys](https://console.groq.com/keys) and put it in
   `GROQ_API_KEY`. Pick a model from [their model list](https://console.groq.com/docs/models), for
   example `openai/gpt-oss-20b`.
3. **OpenRouter.** Create a key at [openrouter.ai/keys](https://openrouter.ai/keys). Pick any model whose id
   ends in `:free` from [the free model list](https://openrouter.ai/models?max_price=0) and put it in
   `OPENROUTER_MODEL`.

When the server starts, it prints the providers it will use, in order.

## Running with Ollama (local, no key)

1. Install [Ollama](https://ollama.com) and pull a model: `ollama pull llama3.2`.
2. In `apps/server/.env`, set `AI_PROVIDER_ORDER=ollama` (or add it to the list, e.g.
   `gemini,ollama`). Also set `OLLAMA_MODEL=llama3.2`.
3. Run `pnpm dev`.

## Environment variables (`apps/server/.env`)

| Variable                                              | Default                     | Meaning                                                                                     |
| ----------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------- |
| `PORT`                                                | `8787`                      | API port                                                                                    |
| `CORS_ORIGIN`                                         | `http://localhost:5173`     | Comma-separated origins allowed to call the API                                             |
| `TRUST_PROXY`                                         | `false`                     | Read the client IP from `X-Forwarded-For` / `CF-Connecting-IP` (behind a CDN)               |
| `AI_PROVIDER_ORDER`                                   | `gemini,groq,openrouter`    | Providers to try, in order. Providers without a key or model are skipped                    |
| `GEMINI_API_KEY`, `GEMINI_MODEL`                      |                             | Gemini, through its OpenAI-compatible endpoint. Any `*_MODEL` can list backups after commas |
| `GEMINI_REASONING_EFFORT`, `GROQ_REASONING_EFFORT`    | `low`                       | How long thinking models think first; lower answers sooner. Empty = model default           |
| `GROQ_API_KEY`, `GROQ_MODEL`                          |                             | Groq                                                                                        |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`              |                             | OpenRouter (`:free` models)                                                                 |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL`                     | `http://localhost:11434/v1` | Local Ollama                                                                                |
| `AI_TIMEOUT_MS`                                       | `45000`                     | Max wait for the first token (and between tokens) before trying the next one                |
| `AI_HEDGE_MS`                                         | `5000`                      | Head start before also asking the next provider; first to answer wins. 0 = off              |
| `RATE_LIMIT_PER_MINUTE`, `RATE_LIMIT_PER_DAY`         | `10`, `200`                 | Per-IP limits; over the limit you get a friendly 429                                        |
| `MAX_NODES`, `MAX_CHARS`                              | `300`, `30000`              | Input size limits per request                                                               |
| `CACHE_TTL_SECONDS`                                   | `600`                       | How long identical requests are answered from cache                                         |
| `PUBLIC_URL`                                          | the request's origin        | Where the web app lives, for MCP board links (`http://localhost:5173` in `pnpm dev`)        |
| `MCP_RATE_LIMIT_PER_MINUTE`, `MCP_RATE_LIMIT_PER_DAY` | `20`, `300`                 | Per-IP limits on boards made through the MCP                                                |

For the web app, `VITE_API_URL` (in `apps/web/.env`) is only needed when the API is on a
different origin, which is usually only in production.

**Keys never reach the browser.** Every AI call goes through the server. Keys are read from
environment variables only and are never logged. `.env` is git-ignored.

## How the AI sees your drawing

`selectionToGraph` (in `packages/shared`) turns Excalidraw elements into a compact graph:

```
NODES:
n1 [start_end] "User opens app"
n2 [decision] "Has account?"
n3 [process] "Enter email + password"
EDGES:
n1 -> n2
n2 -> n3 (yes)
DANGLING ARROWS:
a1: head not attached (other end at n3)
```

- Diamonds become decisions, and ovals or "Start/End" steps become start/end nodes. Free text becomes a
  note, or a caption of the nearest shape when it sits right next to one. Freehand drawings become sketches.
- Arrows become directed edges, and arrow labels (e.g. yes or no) become edge labels. Arrows that aren't
  connected at an end are reported as dangling. Plain lines are ignored.
- Groups and frames become sections, and a frame's name becomes the section title.
- Coordinates, colours and styles are never sent. Short ids (`n1`, `a1`, `g1`) map back to the real
  elements, so the panel can select and zoom to what the AI mentions.

## Deploying

**Cloudflare (recommended): one Worker serves the app and the API on one URL.** The config is
`apps/server/wrangler.jsonc`; the web app's files are served as static assets and only `/api/*` runs the
server code, so no CORS setup is needed.

1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com).
2. `pnpm install`, then `pnpm dlx wrangler login` (approve in the browser).
3. `pnpm run deploy` builds the web app and publishes everything. It prints your URL
   (`https://sketchmind.<your-subdomain>.workers.dev`).
4. Add the API keys once, from `apps/server` (each one is prompted for, and goes straight to Cloudflare):
   `pnpm dlx wrangler secret put GEMINI_API_KEY`, then the same for `GROQ_API_KEY` and `OPENROUTER_API_KEY`.
5. Model names, limits and timeouts are plain settings under `vars` in `wrangler.jsonc`. Change them there
   and run `pnpm run deploy` again.

Every later update is just `pnpm run deploy`. A custom domain can be added in the Cloudflare dashboard
(Workers & Pages → sketchmind → Settings → Domains & Routes).

**Other hosts.**

**Web app.** Run `pnpm --filter @sketchmind/web build` and deploy `apps/web/dist` to any static host
(Vercel, Netlify, Cloudflare Pages). Set `VITE_API_URL` at build time if the API lives elsewhere.

**API, as a normal Node server** (Render, Railway, Fly.io, a VPS). Run `pnpm --filter @sketchmind/server build`
and then `node apps/server/dist/node.js` with the environment variables set. Set `CORS_ORIGIN` to your web URL.

**API, serverless.** `apps/server/src/worker.ts` exports a standard `fetch` handler, so it runs on
Cloudflare Workers (`wrangler deploy` with `main = "apps/server/src/worker.ts"`) and on Vercel
Functions. Set the same variables in the platform's settings. The rate limiter and cache live in memory, so
each instance counts separately. That's fine for a small app; for stricter limits, swap in a shared store such
as Upstash Redis or Cloudflare KV.

## Sketchmind MCP: boards from Claude, ChatGPT and others

The server is also an MCP server at `/mcp` (on the live site:
`https://sketchmind.samakcha.workers.dev/mcp`). It has four tools:

- `create_flow_board`: a title, next steps and a Mermaid flowchart, for steps and decisions. Boxes can
  get a pen colour (white, black/blue, orange) and a background (pastel yellow, green, blue, pink, or
  hatching).
- `create_mind_map`: a central idea, branches, topics and details, for brainstorms and revision notes.
  Each branch can have its own pen and background.
- `update_flow_board` and `update_mind_map`: change a board made earlier in the same conversation.
  Creating a board gives the assistant a private edit key (the server keeps only its SHA-256 hash);
  with the board id and that key, the assistant can replace the drawing, and the link stays the same.
  The app checks the link when the board opens and whenever its tab comes back into view, swaps the
  old drawing for the new one in the same place, and keeps anything the user drew themselves.

Each returns a link like `…/b/x7k2pq9m4t`. Opening the link draws the board (as normal, editable
shapes) on a new board and puts the steps or outline in the chat. The board is copied into that
browser; opening the same link again reopens that copy.

- Links are random, 10 characters, and expire after 90 days without being opened. Anyone with a
  link can open a copy.
- Boards are kept in Cloudflare KV (the `BOARDS` binding in `wrangler.jsonc`). The first
  `pnpm run deploy` creates the namespace for you. In `pnpm dev` they're kept in memory.
- No sign-in, and no AI calls on our side: the assistant writes the plan, Sketchmind only draws it.
- KV's free tier allows 1,000 new boards a day across everyone.

**Add it to Claude** (any plan; the Free plan allows one custom connector): Customize → Connectors →
Add custom connector → paste the `/mcp` URL → Add. Then ask, for example, "Plan my hostel textbook swap
app and draw it in Sketchmind."

**Add it to ChatGPT:** go to chatgpt.com/plugins → + → Add custom MCP server → paste the `/mcp` URL
under Server URL → Authentication: No authentication → confirm, create it, and install it.

**Try it locally:** with `pnpm dev` running, the endpoint is `http://localhost:8787/mcp` and links point
to `http://localhost:5173`. The [MCP Inspector](https://github.com/modelcontextprotocol/inspector) can
call the tool by hand.

## Data and privacy

Boards are stored only in your browser. When you use an AI action, the text and structure
of the selection are sent to a third-party AI provider through the Sketchmind server. Free
tiers may use that data for training, so avoid sending anything sensitive. The Settings
dialog in the app says the same.

Boards made through the MCP are the exception: the plan an assistant sends is stored on the
server (Cloudflare KV) for 90 days so its link works, and anyone with the link can open it.

## Roadmap

- **Phase 2:** ask questions about a selection, turn a board into tasks, export as a document,
  study mode (flashcards and a quiz), text to diagram via Mermaid, and "clean up my diagram".
- **Phase 3:** on-device Chrome AI, live summary, "catch me up" diffs, search across boards,
  collaboration, and handwriting recognition.
