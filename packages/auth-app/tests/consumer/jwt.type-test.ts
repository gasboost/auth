import type { AppsScriptAuth, JwtOptions } from "@gasboost/auth";
import { handlers } from "../../src/handlers";

export function jwtHandlerTypes(
  jwtAuth: AppsScriptAuth<undefined, undefined, never, undefined, JwtOptions>,
  legacyAuth: AppsScriptAuth,
): void {
  const jwtHandlers = handlers(jwtAuth);
  const jwtSignIn = jwtHandlers.signInAppsScript({});
  const accessToken: string = jwtSignIn.accessToken;
  void accessToken;
  jwtHandlers.refreshToken({ refreshToken: "refresh" });
  jwtHandlers.signOut({ refreshToken: "refresh" });
  // @ts-expect-error JWT signOut does not take a session ID.
  jwtHandlers.signOut({ sessionId: "session" });

  const legacyHandlers = handlers(legacyAuth);
  const legacySignIn = legacyHandlers.signInAppsScript({});
  // @ts-expect-error Legacy sign-in does not return a JWT.
  void legacySignIn.accessToken;
  legacyHandlers.signOut({ sessionId: "session" });
  // @ts-expect-error Refresh is absent without JWT configuration.
  legacyHandlers.refreshToken({ refreshToken: "refresh" });
}
