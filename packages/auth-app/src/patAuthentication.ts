import type { AppsScriptMiddleware } from "@gasboost/app";
import type { AppsScriptAuthPat } from "@gasboost/auth";
import { AuthError, AUTH_ERROR_CODES } from "@gasboost/auth/errors";

import type { PatAuthState } from "./AuthState";

export function patAuthentication(auth: {
  pat?: Pick<AppsScriptAuthPat, "verify">;
}): AppsScriptMiddleware<Record<never, never>, PatAuthState> {
  return (context, next) => {
    const invocation = context.invocation;
    const tokens =
      invocation.type === "get" || invocation.type === "post"
        ? invocation.request.queries("pat")
        : undefined;
    const token = tokens?.length === 1 ? tokens[0] : undefined;
    const pat = token ? auth.pat?.verify(token) : null;

    if (!pat) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.UNAUTHORIZED,
        message: "Unauthorized",
      });
    }

    context.state.set("pat", pat);
    context.state.set("principal", {
      userId: pat.userId,
      permissions: pat.permissions,
    });
    return next();
  };
}
