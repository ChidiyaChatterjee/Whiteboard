# Whiteboard

A local-first visual thinking workspace built with React, TypeScript, and a custom HTML Canvas 2D editor, paired with a small FastAPI backend boundary for health checks and optional AI requests.

---

## Architecture

### Frontend (`frontend/`)

- **Routing (`src/app/router.tsx`)**: Client-side routing via React Router v7 across `/` (`LandingPage`), `/login` and `/signup` (`AuthPage`), `/dashboard` (`DashboardPage`), `/templates` (`TemplatesPage`), `/settings` (`SettingsPage`), and `/board/:id` / `/shared/:token` (`WorkspacePage`).
- **Canvas Workspace (`src/features/canvas/`)**: HTML Canvas 2D & Konva-backed interactive board stage (`CanvasStage`, `MiniMap`), freehand stroke capture (`xy-pressure-v1`), library shapes (`Process`, `Decision`, `Start / end`, sticky notes), inline text editing, undo/redo history, and board export.
- **State (`src/stores/`)**: Zustand stores for canvas state (`canvasStore.ts`) and persistent editor preferences (`settingsStore.ts` for canvas grid and local autosave).
- **Persistence (`src/services/`)**: Dual client-side storage using `localStorage` (`boardStorage.ts`) for fast initial hydration paired with `IndexedDB` v2 (`persistence.ts` — database `whiteboard.documents`, store `boards`).
- **Marketing & Portfolio Shell (`src/features/marketing/`, `dashboard/`, `templates/`, `settings/`, `auth/`)**: Scoped landing page (`LandingPage.css`) using `motion` scroll transforms, isolated from `.workspace*` styles so canvas layout and rendering remain untouched.

### Backend (`backend/`)

- `app/main.py`, `app/core/config.py` — FastAPI application setup and configuration.
- `app/api/routes/health.py` — Health probe endpoint (`/api/health`).
- `app/api/routes/ai.py` & `app/schemas/ai.py` — Validated AI request boundary.

---

## Technical Decisions & Engineering Challenges

1. **StrictMode-Safe IndexedDB Reconciliation**
   - Mounting `DashboardPage` under React `StrictMode` reads `localStorage` synchronously on initial render while reconciling asynchronously with `IndexedDB`. `deduplicateBoards` in `boardStorage.ts` merges entries by board `id` and optional `seedKey` keeping the newer timestamp so refreshing or hydrating never creates duplicate entries.
2. **Inline Shape Label Editing & Long Text Wrapping**
   - Double-clicking a library shape or pressing `Enter` focuses an inline text overlay while hiding the underlying canvas label so text does not overlap, and suppresses board tool shortcuts (`V`, `H`, `R`, `O`, `A`, `P`, `T`, `E`, `Delete`, `Backspace`) while editing. Shape labels wrap unbroken words cleanly inside shape bounds using canvas clipping (`ctx.clip()`).
3. **Scroll-Linked Landing Page Motion Without Scroll Jank**
   - Marketing scroll effects (`useScroll` + `useTransform` on a dedicated `pageRef` scroll container) drive `transform` styles directly through Framer Motion `MotionValue` instances instead of triggering React state re-renders per scroll frame, with memoized sections (`ScrollStorySection`, `StepsShowcaseSection`, `CapabilitiesSection`) and scoped `LandingPage.css`.
4. **Progressive Accessibility & Environment Guards**
   - Viewport scroll-reveal triggers guard against missing `IntersectionObserver` APIs (such as `jsdom`), `@media (prefers-reduced-motion: reduce)` flattens parallax/wipe transforms and switches the horizontal capability reel to a static grid, and visible `:focus-visible` outlines are enforced across interactive controls.

---

## Development Setup

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Runs Vite dev server at `http://127.0.0.1:5173`.

### Backend

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Runs FastAPI at `http://127.0.0.1:8000` (`/api/health`).

To enable the optional AI route, copy `backend/.env.example` to `backend/.env` and set `AI_API_KEY`, `AI_API_BASE`, and `AI_MODEL`. Without credentials, the AI endpoint intentionally returns `503 AI_NOT_CONFIGURED` while local canvas editing continues to work normally.

---

## Verification & Testing

Run from `frontend/`:

```powershell
npm test      # Vitest unit & React Testing Library integration suites
npm run lint  # ESLint static checks
npm run build # TypeScript compilation (tsc -b) + Vite production bundle
```

- **Unit tests (`tests/unit/`)**: Freehand geometry, object bounding boxes, board schema validation, export serialization, `canvasStore` actions, storage deduplication, and `MiniMap`.
- **Integration tests (`tests/integration/`)**: `CanvasStage` drawing & inline sticky/shape editing, `WorkspacePage` autosave & label persistence, `DashboardPage` hydration/duplication/rename/delete/sort/error notice, `TemplatesPage` modal & copy guards, `SettingsPage` storage toggles, `AuthPage` form validation, and `LandingPage` interactions.

---

## Known Limitations

- **Local-only storage**: Boards and preferences are stored only in the current browser (`IndexedDB` and `localStorage`); clearing browser data removes unexported boards, and there is no cloud account sync across devices.
- **UI-only authentication**: `/login` and `/signup` provide client-side email/password validation and route navigation into `/dashboard`, without server-backed sessions or token verification.
- **Single-user editing**: Real-time multi-user collaboration over WebSockets is not implemented.
- **No Playwright browser suite configured**: Layout verification relies on Vite production builds, responsive CSS media breakpoints, and Vitest `jsdom` tests rather than an automated headless browser runner.
