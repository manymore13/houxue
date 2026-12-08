# Contributing to Houxue (厚雪)

Thank you for your interest in contributing to **Houxue**! Whether it's a bug fix, performance improvement, documentation polish, or new feature, every contribution helps.

## Development Setup

### Prerequisites
- [Node.js 20+](https://nodejs.org/)
- [Rust 1.85+](https://www.rust-lang.org/tools/install)
- Platform WebView / Tauri prerequisites ([Tauri 2 Prerequisites](https://v2.tauri.app/start/prerequisites/))

### Local Commands

```bash
# Install frontend dependencies
npm install

# Frontend preview in browser (uses mockBackend)
npm run dev

# Full desktop app with Rust backend
npm run tauri dev

# Verify frontend TypeScript + Vite build
npm run build

# Run all Rust unit & E2E tests
cargo test --manifest-path src-tauri/Cargo.toml
```

## Architecture Guidelines

1. **Dual-Backend Parity**: Any new Tauri command must be wired across `src-tauri/src/lib.rs`, `src/services/backend.ts`, `src/services/tauriBackend.ts`, and `src/services/mockBackend.ts` so browser preview and desktop builds stay in sync.
2. **Zustand Selectors**: Use atomic selectors (`useStore((s) => s.field)`) rather than returning newly constructed objects inside selectors.
3. **Session Backward Compatibility**: New fields in Rust `SessionState` must provide `#[serde(default)]` so existing users' `session.json` never fails to load.
4. **Conventional Commits**: Use clear prefixes such as `feat(editor): ...`, `fix(git): ...`, `docs: ...`, `chore(ci): ...`.

## Submitting a Pull Request

1. Fork the repository and create a branch from `main`.
2. Make focused changes and add tests where appropriate.
3. Ensure both `npm run build` and `cargo test --manifest-path src-tauri/Cargo.toml` pass with zero errors.
4. Open a Pull Request describing the motivation, changes, and screenshots (for UI changes).

## License

By contributing to Houxue, you agree that your contributions will be licensed under the [Apache License 2.0](./LICENSE).
