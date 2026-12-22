# Sketchmind roadmap and open questions

## Agreed order of work

1. **Merge Phase 1** (PR #1).
2. **AI assistant chat** in the AI panel: sees this board, a selection, or all boards; answers can point
   to shapes; chat history saved per board in the browser.
3. **Onboarding**: welcome card (name, what you use it for), a short guided tour, and a
   "draw your first flow" checklist that ends with the AI. The tour is replayable from the menu.
4. **Memory** (built in, stored in the browser, behind one `MemoryStore` interface so Mem0 can be
   swapped in later):
   - running summary per board
   - search across boards (MiniSearch, local)
   - "About you" facts, visible and deletable in Settings
5. **Go live online**: web app on Cloudflare Pages or Vercel, AI server on Cloudflare Workers.
6. **Collaboration**: share-by-link live boards (no login at first), end-to-end encrypted,
   live cursors with names; synced through Cloudflare Durable Objects.
7. Later, if needed: **accounts / login** (e.g. Supabase or Clerk) for sync across devices,
   permanent team boards, edit vs. view permissions, and cloud memory such as Mem0.

## Open questions (to decide later)

Collaboration:

- When someone flips the board colour, does it flip for everyone or only for them?
- Is the AI chat on a shared board shared by everyone, or private to each person?
- Is memory (board summary, About-you facts) shared or per person on a shared board?
- Privacy: asking the AI on a shared board sends teammates' work too. How and where do we tell people?

Accounts and memory:

- When (if ever) to add login, and with which service.
- Whether to move memory to Mem0 (hosted or self-hosted) once accounts exist.
