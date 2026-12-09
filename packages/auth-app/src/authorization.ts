import { AuthError, AUTH_ERROR_CODES } from "@gasboost/auth/errors";
import type { AppsScriptMiddleware } from "@gasboost/app";
import {
  AppsScriptAuthorization,
  type PermissionRequirement,
  type PermissionStatement,
} from "@gasboost/auth";

import type { AuthState } from "./AuthState";

export function authorization<const TStatement extends PermissionStatement>(
  service: {
    can: (
      userId: string,
      requirement: PermissionRequirement<TStatement>,
      permissions?: readonly string[] | null,
    ) => boolean;
  },
  requirement: NoInfer<PermissionRequirement<TStatement>>,
): AppsScriptMiddleware<AuthState, AuthState> {
  return (context, next) => {
    const principal = context.state.get("principal");
    if (!principal?.userId) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.UNAUTHORIZED,
        message: "Unauthorized",
      });
    }

    const { userId, permissions } = principal;
    // A legacy two-argument service could silently ignore a PAT scope.
    const allowed =
      permissions === null
        ? service.can(userId, requirement)
        : Array.isArray(permissions) &&
          service instanceof AppsScriptAuthorization &&
          service.can(userId, requirement, permissions);
    if (allowed !== true) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.FORBIDDEN,
        message: "Forbidden",
      });
    }

    return next();
  };
}
