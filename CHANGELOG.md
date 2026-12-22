# Changelog

## 2026-12-22 — JWT authentication

- `@gasboost/auth@0.18.0`: Opt-in HS256 access tokens, verification-only configuration, rotating hashed refresh tokens, and sliding Session TTL.
- `@gasboost/auth-client@0.10.0`: Memory-only access tokens, persisted refresh tokens, asynchronous RPC metadata, single-flight refresh, and logout coordination.
- `@gasboost/auth-app@0.13.0`: JWT authentication middleware and typed refresh RPC handlers.
- `@gasboost/auth-sheetorm@0.7.3`: Extend the auth peer range to 0.18.
- `@gasboost/auth-realtime-firebase@0.6.3`: Extend the auth-app peer range to 0.13 and use the compatible client version in development.

The release workflow reads package versions directly. These manifest updates are the release bumps for this change; no additional JWT changeset is applied.
