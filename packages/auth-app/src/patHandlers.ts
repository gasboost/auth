import type { AppsScriptContext } from "@gasboost/app";
import type { AppsScriptAuthPat, CreatePatInput } from "@gasboost/auth";
import { AuthError, AUTH_ERROR_CODES } from "@gasboost/auth/errors";

import type { SessionAuthState } from "./AuthState";

type SessionContext = AppsScriptContext<SessionAuthState, SessionAuthState>;
type CreatePatRpcInput = Omit<CreatePatInput, "expiresAt"> & {
  readonly expiresAt: string | null;
};

function requireSession(context: SessionContext): string {
  const session = context.state.get("session");
  const principal = context.state.get("principal");
  if (
    context.invocation.type !== "call" ||
    !session?.userId ||
    principal?.userId !== session.userId ||
    principal.permissions !== null
  ) {
    throw new AuthError({
      code: AUTH_ERROR_CODES.UNAUTHORIZED,
      message: "Unauthorized",
    });
  }
  return session.userId;
}

/** Register these RPCs after authentication(auth). */
export function patHandlers(auth: {
  pat: Pick<AppsScriptAuthPat, "create" | "list" | "revoke">;
}) {
  return {
    createPat(input: CreatePatRpcInput, context: SessionContext) {
      const userId = requireSession(context);
      const { name, expiresAt, permissions } = input;
      if (expiresAt !== null && typeof expiresAt !== "string") {
        throw new Error("PAT expiration must be a future date or null");
      }
      return auth.pat.create(userId, {
        name,
        expiresAt: expiresAt === null ? null : new Date(expiresAt),
        permissions,
      });
    },
    listPats(_input: undefined, context: SessionContext) {
      return auth.pat.list(requireSession(context));
    },
    revokePat({ patId }: { readonly patId: string }, context: SessionContext) {
      const userId = requireSession(context);
      // An unknown ID and another user's ID have the same no-op response.
      if (auth.pat.list(userId).some((pat) => pat.id === patId)) {
        auth.pat.revoke(patId);
      }
      return null;
    },
  };
}
