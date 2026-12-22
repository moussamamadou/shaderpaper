# CLAUDE.md

Guidance for Claude Code (claude.ai/code) when working in this repository.

## What this is

**ShaderPaper** — an e-commerce brand selling posters of generative shader art, where the
buyer customizes the piece before ordering a physical print.

ShaderPaper itself is still an **analysis workspace**: no shop code. Written analysis goes in `docs/`.

The one application here is **Wallshader** in `wallshader/`, a standalone Astro site for making
generative wallpapers. It has its own `README.md`; design notes and known limits are in
`docs/wallshader.md`. Run `npm run check` and `npm run build` there before pushing.

## Status

Early. **Decided:** ShaderPaper is a separate project — the map + star-sky brand in
`/Users/moussa/Developpement/poster-business` continues independently and is not being
replaced. Still open: positioning, stack, pricing, supplier. See `docs/concept.md`.

## Relationship to poster-business

`/Users/moussa/Developpement/poster-business` is a sibling workspace for a *different* brand:
premium personalized map + star-sky posters (FR-first, emotion/gift-driven, occasion SEO).
ShaderPaper shares the physical-print supply chain and possibly the stack, but the demand
model is not the same — do not assume analysis carries over between the two.

## Conventions

- New analysis output belongs in `docs/`.
- Keep speculation labelled as speculation. This workspace's value is an honest read of the
  idea, not a pitch deck for it.
