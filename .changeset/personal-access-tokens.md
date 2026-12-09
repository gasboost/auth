---
"@gasboost/auth": minor
"@gasboost/auth-app": minor
"@gasboost/auth-sheetorm": minor
"@gasboost/auth-realtime-firebase": minor
---

Add opt-in personal access tokens for synchronous Apps Script HTTP handlers.
Tokens are displayed when issued and stored as SHA-256 digests. Scoped tokens
are bounded by the user's current permissions. The management RPCs require a
session and manage the signed-in user's tokens.

Breaking change for auth-app consumers. Use AuthState for the shared principal,
SessionAuthState for session-only handlers, and PatAuthState for PAT handlers.
Update custom authentication middleware to populate principal. The Firebase RPC
adapter now uses SessionAuthState.
