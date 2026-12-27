# Contributing

Contributions are welcome under the [MIT License](LICENSE). By participating in this project, you agree to abide by the [Code of Conduct](CODE_OF_CONDUCT.md).

## Workflow

1. Open an issue first to discuss non-trivial changes, new mechanics, or architectural updates, and read [`GLOSSARY.md`](GLOSSARY.md) plus [`docs/spec/README.md`](docs/spec/README.md).
2. Branch from `main`.
3. Add or update tests alongside your changes (`>= 90%` changed-line coverage is enforced in CI) and run the verification commands in [the managed checks](docs/agent-rules.md#commands) and [the project guide](AGENTS.md#commands):
   - `pnpm run format:check`
   - `pnpm run lint`
   - `pnpm run typecheck`
   - `pnpm run test:coverage`
   - `pnpm run build`
   - `pnpm run test:e2e`
   - `uvx --exclude-newer "7 days" pre-commit run --all-files`
4. Keep `src/sim/` pure (zero DOM/Node imports, deterministic FNV-1a hashing). If simulation rules or levels change, re-record golden replays with `pnpm run replays:record` (or `pnpm run replays:rehash`).
   If a model in `src/render/cast/` or the frame plan in `scripts/sprites/` changes, run `pnpm run sprites:bake` and commit the new sheets.
   If `scripts/seabeds/` changes, run `pnpm run seabeds:bake` and commit the new pictures.
5. Open a PR with a [Conventional Commits](https://www.conventionalcommits.org/) title (`feat: …`, `fix: …`, `docs: …`, `chore: …`). PRs are squash-merged once `CI/ci-ok` passes and review threads are resolved.

Security issues: please report privately per [`SECURITY.md`](SECURITY.md) rather than opening a public issue.
