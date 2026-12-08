import { AuthError, AUTH_ERROR_CODES } from "@gasboost/auth/errors";
import type { AppsScriptMiddleware } from "@gasboost/app";
import type {
  PermissionRequirement,
  PermissionStatement,
} from "@gasboost/auth";

import type { AuthState } from "./AuthState";

export function authorization<const TStatement extends PermissionStatement>(
  service: {
    can: (
      userId: string,
      requirement: PermissionRequirement<TStatement>,
    ) => boolean;
  },
  requirement: NoInfer<PermissionRequirement<TStatement>>,
): AppsScriptMiddleware<AuthState, AuthState> {
  return (context, next) => {
    const session = context.state.get("session");
    if (!session?.userId) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.UNAUTHORIZED,
        message: "Unauthorized",
      });
    }

    if (service.can(session.userId, requirement) !== true) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.FORBIDDEN,
        message: "Forbidden",
      });
    }

    return next();
  };
}
