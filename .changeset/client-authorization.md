---
"@gasboost/auth": minor
"@gasboost/auth-app": minor
"@gasboost/auth-sheetorm": patch
"@gasboost/auth-realtime-firebase": patch
---

Add static trusted client permissions and opt-in clientAuthorization for service
and delegated routes. Existing authentication-only routes are unchanged.

The manifests already include these bumps. This release also includes the
pending trusted-clients changeset, with one minor increment per affected package
including auth-client. Publish core and auth-client before auth-app, then the
adapters.
