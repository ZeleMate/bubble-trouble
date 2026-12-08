# Prototype: a denser, richer level 1

Throwaway page to judge one question: does the Retro game feel closer to the 1996 original with a dense Bubble maze, large shaded Bubbles, a detailed reef background and a score strip along the bottom?

Run `pnpm run dev`, then open `/prototypes/level-1-look/` on the address Vite prints. The current game stays at `/`. Keys are the same: arrows or WASD to move, Space to push, P to pause, M to mute.

It runs the real simulation and rules. Only the Level, the renderer and the page styling are new, and nothing here is part of `pnpm run build`. All art is drawn by code and the layout is original (see the clean-room rules in `docs/spec/README.md`).
