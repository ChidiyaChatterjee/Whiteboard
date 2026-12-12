# WHITEBOARD Security Notes

## Authentication

The current prototype provides local-only board storage and demo navigation. Authentication providers and server-side sessions are not yet active.

## AI

- Provider API keys remain in backend environment variables.
- AI requests use Pydantic validation.
- The frontend receives validated operation structures through the backend.
- AI operations require preview and approval before mutating the canvas.
- No provider is called when `AI_API_KEY` is absent.

## Board access

Private board persistence is not currently backed by PostgreSQL or RLS. Boards stored in browser `localStorage` must be treated as local demo data.

The intended production control is:

- authenticated server sessions
- board ownership and membership checks
- owner/editor/viewer permissions
- share tokens with expiration and revocation
- RLS policies for every private table

## Remaining risks

- Browser local storage is not private server storage.
- Share routes are prepared but do not enforce real authorization.
- AI provider integration requires credentials and provider-specific adapters.
- Public AI endpoints must add authentication and rate limiting before deployment.
