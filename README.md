# Whiteboard

A local-first visual thinking workspace with a custom HTML Canvas 2D editor.

## Development

```powershell
cd frontend
npm install
npm run dev
```

Frontend: `http://127.0.0.1:5173`

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Backend: `http://127.0.0.1:8000`
Health: `http://127.0.0.1:8000/api/health`

## Structure

- `frontend/` — React, TypeScript, Canvas 2D renderer, Zustand state, and browser-based board storage
- `backend/` — FastAPI health and validated AI integration boundary
- `docs/` — Architecture documentation

## AI configuration

Copy `backend/.env.example` to `backend/.env` and configure:

- `AI_API_KEY`
- `AI_API_BASE`
- `AI_MODEL`

Without credentials, the AI endpoint intentionally returns `503 AI_NOT_CONFIGURED`; canvas editing continues to work.
