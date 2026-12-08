---
"@gasboost/auth": minor
"@gasboost/auth-app": minor
"@gasboost/auth-sheetorm": minor
"@gasboost/auth-realtime-firebase": minor
---

Breaking change for the pre-1.0 GAS server packages. Auth APIs, repositories,
session storage, sign-in hooks, user data, and password reset delivery now run
synchronously. Replace Promise-returning callbacks, consume returned values
directly, and catch synchronous exceptions. HTTP authorization requires a
verified session in State from an earlier middleware. The browser auth client
and the Apps Script RPC transport retain their asynchronous contracts.
