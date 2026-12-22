import { authCore } from "../core/authCore";
import type { AuthStorage } from "../core/AuthStorage";
import type { AuthRemote } from "./AuthRemote";
import type { AuthSession } from "./types";

/** IDs must be normalized to application User IDs by the consumer. */
export interface ExternalAuth {
  getUserId(): Promise<string | null>;
  signIn(userId: string): Promise<void>;
  signOut(): Promise<void>;
}

export type AuthClientHooks<TResult extends AuthSession> = {
  afterSignIn?: (result: TResult) => void | Promise<void>;
  afterSignOut?: () => void | Promise<void>;
};

export type ExternalAuthOptions<TSession extends AuthSession> =
  | { externalAuth?: undefined; getUserId?: (session: TSession) => string }
  | { externalAuth: ExternalAuth; getUserId: (session: TSession) => string };

function expiresSoon(token: string, leewayMs: number): boolean {
  try {
    const payload = token.split(".")[1];
    if (!payload) return true;
    const claims = JSON.parse(
      atob(payload.replace(/-/g, "+").replace(/_/g, "/")),
    ) as { exp?: unknown };
    return (
      typeof claims.exp !== "number" ||
      claims.exp * 1000 <= Date.now() + leewayMs
    );
  } catch {
    return true;
  }
}

function authFailure(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "UNAUTHORIZED"
  );
}

function sameRefreshSession(first: string, second: string): boolean {
  const a = first.split(".");
  const b = second.split(".");
  return (
    a.length === 4 &&
    b.length === 4 &&
    a[0] === "r1" &&
    b[0] === "r1" &&
    a[1] === b[1]
  );
}

export function authClient<
  TSession extends AuthSession,
  TSignInInput,
  TSignUpInput,
  TSignInSession extends AuthSession = TSession,
  TSignUpSession extends AuthSession = TSession,
>({
  remote,
  storage,
  hooks,
  externalAuth,
  getUserId,
  jwt,
}: {
  remote: AuthRemote<
    TSession,
    TSignInInput,
    TSignUpInput,
    TSignInSession,
    TSignUpSession
  >;
  storage: AuthStorage;
  hooks?: AuthClientHooks<TSignInSession | TSignUpSession>;
  jwt?: { refreshLeewayMs?: number };
} & ExternalAuthOptions<TSession | TSignInSession | TSignUpSession>) {
  const core = authCore<TSession | TSignInSession | TSignUpSession>({
    storage,
    ...(jwt
      ? {
          persistedToken: (session: AuthSession) => {
            if (!session.refreshToken)
              throw new Error("JWT session requires a refresh token");
            return session.refreshToken;
          },
        }
      : {}),
  });
  let revision = 0;
  let comparisonRevision = 0;
  let refreshFlight: Promise<string | null> | null = null;
  let blockedRefreshToken: string | null = null;
  const refreshRequests = new Set<{
    sourceToken: string;
    promise: Promise<TSession>;
  }>();

  function beginRevision(): number {
    refreshFlight = null;
    return ++revision;
  }

  async function waitForOtherTab(
    token: string,
    current: number,
  ): Promise<string | null> {
    for (let attempt = 0; attempt < 180; attempt++) {
      const changed = storage.get();
      if (changed !== token) return changed;
      if (revision !== current) return null;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return storage.get() !== token ? storage.get() : null;
  }

  async function restoreSession(current: number): Promise<TSession | null> {
    if (jwt) {
      await getAccessToken();
      return current === revision
        ? (core.getSession() as TSession | null)
        : null;
    }
    const token = storage.get();
    if (token === null || token.trim().length === 0) {
      if (current === revision) core.setSession(null);
      return null;
    }
    const session = await remote.getSession(token);
    if (current === revision && storage.get() === token) {
      core.setSession(session);
    }
    return session;
  }

  async function refreshAccessToken(): Promise<string | null> {
    if (!jwt) return core.getToken();
    const stored = storage.get();
    if (!stored) {
      if (core.getSession()) core.setSession(null, false);
      return null;
    }
    if (stored === blockedRefreshToken) throw new Error("Re-login required");
    const currentToken = core.getToken();
    if (
      core.getSession()?.refreshToken === stored &&
      currentToken &&
      !expiresSoon(currentToken, jwt.refreshLeewayMs ?? 30_000)
    )
      return currentToken;
    if (!remote.refreshToken)
      throw new Error("JWT remote requires refreshToken");
    const current = revision;
    try {
      let session: TSession;
      const request = {
        sourceToken: stored,
        promise: remote.refreshToken(stored),
      };
      refreshRequests.add(request);
      try {
        session = await request.promise;
      } catch (error) {
        if (storage.get() !== stored) return refreshAccessToken();
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "REFRESH_CONFLICT"
        ) {
          const changed = await waitForOtherTab(stored, current);
          if (changed) return refreshAccessToken();
          if (revision !== current) return core.getToken();
          if (revision === current && storage.get() === stored) {
            blockedRefreshToken = stored;
            core.setSession(null);
          }
        }
        throw error;
      } finally {
        refreshRequests.delete(request);
      }
      if (revision === current && storage.get() === stored) {
        try {
          core.setSession(session);
        } catch (error) {
          blockedRefreshToken = stored;
          core.setSession(null, false);
          throw error;
        }
        blockedRefreshToken = null;
        return session.token;
      }
      return core.getToken();
    } catch (error) {
      if (
        authFailure(error) &&
        revision === current &&
        storage.get() === stored
      ) {
        blockedRefreshToken = stored;
        core.setSession(null);
      }
      throw error;
    }
  }

  function getAccessToken(): Promise<string | null> {
    if (refreshFlight) return refreshFlight;
    const flight = refreshAccessToken();
    refreshFlight = flight;
    void flight
      .finally(() => {
        if (refreshFlight === flight) refreshFlight = null;
      })
      .catch(() => undefined);
    return flight;
  }

  async function authenticate<TResult extends TSignInSession | TSignUpSession>(
    operation: () => Promise<TResult>,
    commit: (session: TResult) => void,
  ): Promise<TResult> {
    const current = beginRevision();
    const session = await operation();
    if (current !== revision) return session;
    if (hooks?.afterSignIn) {
      try {
        await hooks.afterSignIn(session);
      } catch (error) {
        try {
          await remote.signOut(
            jwt ? (session.refreshToken ?? session.token) : session.token,
          );
        } catch {
          // Preserve the consumer hook error even if revocation fails.
        }
        throw error;
      }
    }
    if (current === revision) {
      commit(session);
      blockedRefreshToken = null;
    }
    return session;
  }

  return {
    getState: core.getState,
    getSession: core.getSession,
    getUser: core.getUser,
    getToken: core.getToken,
    getAccessToken,
    subscribe: core.subscribe,
    signIn(input: TSignInInput): Promise<TSignInSession> {
      return authenticate(() => remote.signIn(input), core.setSession);
    },
    signUp(input: TSignUpInput): Promise<TSignUpSession> {
      return authenticate(() => remote.signUp(input), core.setSession);
    },
    async signOut(): Promise<void> {
      const current = beginRevision();
      let expectedStorage = storage.get();
      let token = expectedStorage;
      let revoked = !token || token.trim().length === 0;
      const pending = [...refreshRequests].filter(
        (request) => request.sourceToken === expectedStorage,
      );
      for (
        let attempt = 0;
        token && token.trim() && attempt < (jwt ? 3 : 1);
        attempt++
      ) {
        try {
          await remote.signOut(token);
          revoked = true;
          break;
        } catch (error) {
          let changed = storage.get();
          if (
            jwt &&
            changed === expectedStorage &&
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "REFRESH_CONFLICT"
          ) {
            const outcomes = await Promise.allSettled(
              pending.map((request) => request.promise),
            );
            let recovered: string | undefined;
            for (const outcome of outcomes) {
              if (outcome.status === "fulfilled")
                recovered = outcome.value.refreshToken;
            }
            if (recovered && sameRefreshSession(expectedStorage!, recovered)) {
              token = recovered;
              continue;
            }
            changed = await waitForOtherTab(expectedStorage!, current);
          }
          if (
            !jwt ||
            current !== revision ||
            changed === expectedStorage ||
            !changed ||
            !sameRefreshSession(expectedStorage!, changed) ||
            attempt === 2
          ) {
            if (
              jwt &&
              current === revision &&
              storage.get() === expectedStorage &&
              typeof error === "object" &&
              error !== null &&
              "code" in error &&
              error.code === "REFRESH_CONFLICT"
            ) {
              blockedRefreshToken = expectedStorage;
              core.setSession(null);
            }
            throw error;
          }
          expectedStorage = changed;
          token = changed;
        }
      }
      if (!revoked) throw new Error("Unable to revoke session");
      // A newer operation or another owner of this storage supersedes this one.
      if (current === revision && storage.get() === expectedStorage) {
        core.setSession(null);
        if (current === revision && storage.get() === null) {
          await externalAuth?.signOut();
          if (current === revision && storage.get() === null)
            await hooks?.afterSignOut?.();
        }
      }
    },
    restoreSession(): Promise<TSession | null> {
      return restoreSession(jwt ? revision : beginRevision());
    },
    async isSynced(): Promise<boolean> {
      const comparison = ++comparisonRevision;
      const current = revision;
      const token = storage.get();
      const session = core.getSession();
      const expected = session === null ? null : getUserId?.(session);
      const actual = externalAuth ? await externalAuth.getUserId() : expected;
      return (
        comparison === comparisonRevision &&
        current === revision &&
        storage.get() === token &&
        actual === expected
      );
    },
    async sync(): Promise<{ session: TSession | null; synchronized: boolean }> {
      const current = jwt ? revision : beginRevision();
      const comparison = ++comparisonRevision;
      const session = await restoreSession(current);
      const isCurrent = () =>
        current === revision &&
        comparison === comparisonRevision &&
        storage.get() ===
          (jwt ? (session?.refreshToken ?? null) : (session?.token ?? null));
      if (!isCurrent()) return { session, synchronized: false };
      if (!externalAuth) return { session, synchronized: true };
      const expected = session === null ? null : getUserId(session);
      let actual = await externalAuth.getUserId();
      if (!isCurrent()) return { session, synchronized: false };
      if (actual !== expected) {
        if (expected === null) await externalAuth.signOut();
        else await externalAuth.signIn(expected);
        if (!isCurrent()) return { session, synchronized: false };
        actual = await externalAuth.getUserId();
      }
      return { session, synchronized: isCurrent() && actual === expected };
    },
  };
}

export type AuthClient<
  TSession extends AuthSession = AuthSession,
  TSignInInput = unknown,
  TSignUpInput = unknown,
  TSignInSession extends AuthSession = TSession,
  TSignUpSession extends AuthSession = TSession,
> = ReturnType<
  typeof authClient<
    TSession,
    TSignInInput,
    TSignUpInput,
    TSignInSession,
    TSignUpSession
  >
>;
