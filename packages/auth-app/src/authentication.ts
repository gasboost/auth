import { AuthError, AUTH_ERROR_CODES } from "@gasboost/auth/errors";
import type { AppsScriptMiddleware } from "@gasboost/app";
import type { AppsScriptAuth } from "@gasboost/auth";
import {
  AUTH_METADATA_KEY,
  isAuthMetadata,
} from "@gasboost/auth-client/metadata";

import type { SessionAuthState } from "./AuthState";

export function authentication(auth: {
  session: Pick<AppsScriptAuth["session"], "get">;
}): AppsScriptMiddleware<Record<never, never>, SessionAuthState> {
  return (context, next) => {
    if (context.invocation.type !== "call") {
      return next();
    }

    const metadata = context.invocation.metadata;
    const authMetadata =
      metadata &&
      Object.prototype.hasOwnProperty.call(metadata, AUTH_METADATA_KEY)
        ? metadata[AUTH_METADATA_KEY]
        : undefined;

    if (!isAuthMetadata(authMetadata)) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.UNAUTHORIZED,
        message: "Unauthorized",
      });
    }

    const session = auth.session.get(authMetadata.token);

    if (session === null) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.UNAUTHORIZED,
        message: "Unauthorized",
      });
    }

    context.state.set("session", session);
    context.state.set("principal", {
      userId: session.userId,
      permissions: null,
    });

    return next();
  };
}
