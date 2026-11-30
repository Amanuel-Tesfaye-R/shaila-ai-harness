# Contributing to Shaila AI Harness

1. Fork the repository and create a topic branch.
2. Install dependencies inside `desktop/`:
   ```bash
   cd desktop
   pnpm install
   ```
3. Run typecheck and production bundle before submitting a PR:
   ```bash
   pnpm run typecheck
   npm run build
   ```
4. Never commit API keys, `.env` files, personal workspace paths, or `release/` binaries to Git.
