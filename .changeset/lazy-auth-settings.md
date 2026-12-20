---
"@gasboost/auth": minor
"@gasboost/auth-app": patch
"@gasboost/auth-sheetorm": patch
"@gasboost/auth-realtime-firebase": patch
---

Allow synchronous providers for the email/password and Apps Script enabled and
signup settings. Make the Argon2id pepper optional; omitted or empty pepper uses
no secret, while nonempty values are preserved. Providers are evaluated when
operations need them. The core
manifest already contains the minor version bump. Adapter manifests include
patch bumps for their new peer ranges or packed workspace dependencies. Publish
core before the adapters.
