import type { AppsScriptMiddleware } from "@gasboost/app";
import type { AppsScriptAuthPat } from "@gasboost/auth";
import { AuthError, AUTH_ERROR_CODES } from "@gasboost/auth/errors";

import type { PatAuthState } from "./AuthState";

// @gasboost/app 5.5 stores the GAS event on the request wrapper. Its public
// query methods read merged request parameters, including form fields.
function readPatToken(request: object): string | undefined {
  const { event } = request as { event?: { queryString?: string | null } };
  const query = event?.queryString;
  if (typeof query !== "string") return;

  let token: string | undefined;
  try {
    for (const parameter of query.split("&")) {
      const separator = parameter.indexOf("=");
      const key = separator === -1 ? parameter : parameter.slice(0, separator);
      if (decodeURIComponent(key.replace(/\+/g, " ")) !== "pat-token") continue;
      if (token !== undefined || separator === -1) return;
      token = decodeURIComponent(
        parameter.slice(separator + 1).replace(/\+/g, " "),
      );
    }
  } catch {
    // The decoder's exception must not expose untrusted query values.
    return;
  }
  return token;
}

export function patAuthentication(auth: {
  pat?: Pick<AppsScriptAuthPat, "verify">;
}): AppsScriptMiddleware<Record<never, never>, PatAuthState> {
  return (context, next) => {
    const invocation = context.invocation;
    const token =
      invocation.type === "get" || invocation.type === "post"
        ? readPatToken(invocation.request)
        : undefined;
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
