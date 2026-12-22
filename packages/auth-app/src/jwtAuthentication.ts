import { AuthError, AUTH_ERROR_CODES } from "@gasboost/auth/errors";
import type { JwtService, JwtVerifier } from "@gasboost/auth";
import type { AppsScriptMiddleware } from "@gasboost/app";
import {
  AUTH_METADATA_KEY,
  isAuthMetadata,
} from "@gasboost/auth-client/metadata";
import type { AuthState } from "./AuthState";

export function jwtAuthentication(
  jwt: JwtService | JwtVerifier,
): AppsScriptMiddleware<Record<never, never>, AuthState> {
  return (context, next) => {
    if (context.invocation.type !== "call") return next();
    const metadata = context.invocation.metadata;
    const value =
      metadata &&
      Object.prototype.hasOwnProperty.call(metadata, AUTH_METADATA_KEY)
        ? metadata[AUTH_METADATA_KEY]
        : undefined;
    const claims = isAuthMetadata(value) ? jwt.verify(value.token) : null;
    if (!claims)
      throw new AuthError({
        code: AUTH_ERROR_CODES.UNAUTHORIZED,
        message: "Unauthorized",
      });
    context.state.set("principal", { userId: claims.sub, permissions: null });
    return next();
  };
}
