# SPEC: Project Tree File Operations (Copy / Cut / Paste & Drag-and-Drop Move)

## 1. Goal & Deliverables
Add two core single-selection file management capabilities to the Houxue `ProjectTree`, with consistent behavior across Desktop (Tauri/Rust) and Browser preview (`mockBackend`):

1. **In-Tree Copy / Cut / Paste**:
   - Keyboard shortcuts (`Ctrl+C`, `Ctrl+X`, `Ctrl+V`) scoped strictly to `ProjectTree` focus (never interfering with editor text clipboard or inline inputs).
   - Right-click context menu entries (`Copy`, `Cut`, `Paste`).
   - Visual feedback for cut items (dimmed/semi-transparent row; cleared on `Esc`, new copy/cut, or successful paste).
2. **In-Tree Drag-and-Drop Move**:
   - Drag any file or subdirectory onto another directory, a file (resolving to its parent directory), or the project root to move it directly.
   - Smooth, accident-resistant pointer/drag interaction with a 5px drag threshold, clear drop-target highlighting, and hover-to-expand on collapsed folders (~600ms).

## 2. Scope & Key Decisions

### 2.1 Name Conflict Policy
- **Copy & Paste** (including same-directory `Ctrl+C` -> `Ctrl+V` duplication):
  - Automatically generate a non-conflicting copy name:
    - Files with extension: `foo.md` -> `foo copy.md` -> `foo copy 2.md` -> ...
    - Files without extension / dotfiles / directories: `notes` -> `notes copy` -> `notes copy 2` -> ...
- **Move (Drag-and-Drop or Cut & Paste)**:
  - Never overwrite an existing entry at the destination. Reject with a clear error message surfaced via Toast.

### 2.2 Drag-and-Drop Accident Prevention & WebView2 Stability
- Direct move without a confirmation modal.
- **Pointer Events implementation** (`pointerdown` / `pointermove` / `pointerup` + floating ghost badge + auto-scroll near viewport top/bottom) instead of HTML5 native Drag-and-Drop, avoiding Tauri 2 Windows WebView2 `dragDropEnabled` conflicts.
- **5px drag start threshold** so normal clicks/double-clicks never trigger accidental moves.
- **Drop-target highlight**: hovering over a directory or root highlights that directory; hovering over a file highlights its parent directory.
- **Invalid target blocking**: disallow dragging the project root, dropping onto the item's current parent directory (no-op), or dropping a directory into itself or any of its descendants (segment-boundary path check via `Path::starts_with` / `isPathInside`, never naive string prefix).

### 2.3 Clipboard Scope
- **App-internal tree clipboard only** (`{ mode: "copy" | "cut", path: string, isDir: boolean } | null`).
- Does not read or write the OS text/file clipboard (`CF_HDROP`).
- Automatically clears stale clipboard if the source entry no longer exists at paste time.

## 3. Architecture & Affected Modules

### 3.1 Rust Backend (`src-tauri/src/`)
- `src-tauri/src/fs.rs`:
  - `move_entry(src_path: String, dest_dir: String) -> Result<String, String>`:
    - Runs on `spawn_blocking` (consistent with `fix(fs): run filesystem commands on blocking threads`).
    - Validates source exists, destination is an existing directory, destination is not source's current parent, and (for directories) destination is not source itself or inside source (using canonicalized segment-based path checks).
    - Rejects if target path already exists (case-insensitive check on Windows).
    - Uses `fs::rename`, with fallback to recursive copy + remove if moving across devices/mounts.
    - Returns the new full path.
  - `copy_entry(src_path: String, dest_dir: String) -> Result<String, String>`:
    - Runs on `spawn_blocking`.
    - Validates source exists, destination is an existing directory, and (for directories) destination is not source itself or inside source (prevents infinite recursion).
    - Enforces hard safety guardrails on recursive copy (max 5,000 entries / 500 MB) and skips symlinks to prevent accidental copy-bombs (e.g., `node_modules`) or symlink cycles.
    - Resolves unique copy name (`<stem> copy.<ext>`, `<stem> copy 2.<ext>`, etc.) when target already exists.
    - Copies files or recursively copies directories.
    - Returns the new full path.
- `src-tauri/src/lib.rs`:
  - Register `fs::move_entry` and `fs::copy_entry` in `tauri::generate_handler!`.

### 3.2 Frontend Backend Adapters (`src/services/`)
- `src/services/backend.ts`: add `moveEntry(srcPath: string, destDir: string): Promise<string>` and `copyEntry(srcPath: string, destDir: string): Promise<string>`.
- `src/services/tauriBackend.ts`: invoke `move_entry` and `copy_entry`.
- `src/services/mockBackend.ts`: implement in-memory `moveEntry` and `copyEntry` matching the exact conflict/validation rules for browser preview.

### 3.3 Frontend UI & State (`src/components/sidebar/`, `src/stores/`)
- `src/components/sidebar/ProjectTree.tsx`:
  - Add in-tree clipboard state (`copy` / `cut`) and clear on `houxue:escape`.
  - Add `Copy`, `Cut`, `Paste` items to tree context menu (with `Paste` disabled when clipboard is empty, and `Copy`/`Cut` hidden on root node).
  - Handle `Ctrl+C` / `Ctrl+X` / `Ctrl+V` in tree `onKeyDown` only when not editing an `<input>`/`<textarea>` or inline edit/search box.
  - Implement drag-and-drop move (5px threshold, drop target resolution & highlight, 600ms hover-to-expand collapsed folders, drag ghost/indicator).
  - Refresh source parent dir (on move) and destination dir, select the new path, and update `editorStore` tabs on move.
- `src/stores/editorStore.ts`:
  - Ensure `renameTabPath(oldPath, newPath)` cleanly migrates both single-file tabs and all open tabs under a moved directory prefix without losing dirty buffer state.

## 4. Explicit Non-Goals
- No drag-and-drop import from external OS file managers (Windows Explorer / Finder).
- No OS clipboard (`CF_HDROP`) interoperability.
- No multi-select (`Ctrl`/`Shift` click) batch operations.
- No changes to external delete/rename/dirty-conflict editor tab handling (keep existing 3-layer `useFsSync`).

## 5. Acceptance Criteria
1. `npm run build` passes with 0 TypeScript/Vite errors.
2. `cargo test --manifest-path src-tauri/Cargo.toml` passes, including new unit/E2E tests covering:
   - `copy_entry`: file copy, same-dir duplicate (`foo copy.md` / `foo copy 2.md`), recursive dir copy, and rejecting copy into self/descendant.
   - `move_entry`: file and dir move across directories, rejecting name collision without overwriting, and rejecting move into self/descendant.
3. Real browser UI verification at `http://localhost:5173/` (per `AGENTS.md` §4):
   - Test context menu & keyboard `Ctrl+C` / `Ctrl+X` / `Ctrl+V` (including same-dir duplicate and cut visual dimming).
   - Test drag-and-drop moving a file/folder into another folder and back to root, confirming drop highlight, open-tab path preservation, no layout glitches, and 0 browser Console errors.
