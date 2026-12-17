import type { AppsScriptMiddleware } from "@gasboost/app";
import type { TrustedClientVerifier } from "@gasboost/auth";
import { AuthError, AUTH_ERROR_CODES } from "@gasboost/auth/errors";

import type { AuthState } from "./AuthState";

// Carry only the user claim from the verified envelope, never the client token.
const userClaim = Symbol("trustedUserClaim");
export type ClientAuthState = {
  trustedClientId: string;
  [userClaim]: unknown;
};

function unauthorized(): never {
  throw new AuthError({
    code: AUTH_ERROR_CODES.UNAUTHORIZED,
    message: "Unauthorized",
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value: unknown, key: string): unknown {
  return record(value) && Object.prototype.hasOwnProperty.call(value, key)
    ? value[key]
    : undefined;
}

export function clientAuthentication(auth: {
  trustedClient: Pick<TrustedClientVerifier, "verify">;
}): AppsScriptMiddleware<Record<never, never>, ClientAuthState> {
  return (context, next) => {
    const invocation = context.invocation;
    if (invocation.type !== "post") unauthorized();

    let metadata: unknown;
    try {
      metadata = field(invocation.request.json(), "metadata");
    } catch {
      unauthorized();
    }
    const client = field(metadata, "client");
    const id = field(client, "id");
    if (
      !record(client) ||
      Object.keys(client).length !== 2 ||
      typeof id !== "string" ||
      auth.trustedClient.verify(id, field(client, "token")) !== true
    ) {
      unauthorized();
    }
    context.state.set("trustedClientId", id);
    context.state.set(userClaim, field(metadata, "auth"));
    return next();
  };
}

export function trustedUserAuthentication(): AppsScriptMiddleware<
  ClientAuthState,
  ClientAuthState & AuthState
> {
  return (context, next) => {
    const claim = context.state.get(userClaim);
    const userId = field(claim, "userId");
    if (
      !record(claim) ||
      Object.keys(claim).length !== 1 ||
      typeof userId !== "string" ||
      !/^[^\s\p{Cc}]{1,256}$/u.test(userId)
    ) {
      unauthorized();
    }
    context.state.set("principal", { userId, permissions: null });
    return next();
  };
}
