/** Structural contract of the existing handlers(auth) RPCs. */
export interface AppsScriptAuthRpc {
  signInEmail(input: { email: string; password: string }): Promise<{
    user: unknown;
    session: { id: string };
  }>;
  signUpEmail(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{
    user: unknown;
    session: { id: string };
  }>;
  signInAppsScript(input: Record<string, never>): Promise<{
    user: unknown;
    session: { id: string };
  }>;
  signUpAppsScript(input: { name: string }): Promise<{
    user: unknown;
    session: { id: string };
  }>;
  getSession(input: {
    sessionId: string;
  }): Promise<{ id: string; user?: unknown } | null>;
  signOut(input: never): Promise<unknown>;
}

export interface JwtRefreshRpc {
  signOut(input: { refreshToken: string }): Promise<unknown>;
  refreshToken(input: { refreshToken: string }): Promise<{
    user: unknown;
    session: { id: string };
    accessToken: string;
    refreshToken: string;
  }>;
}

type SignInInput<TClient extends AppsScriptAuthRpc> =
  | { provider: "email"; input: Parameters<TClient["signInEmail"]>[0] }
  | {
      provider: "appsScript";
      input: Parameters<TClient["signInAppsScript"]>[0];
    };

type SignUpInput<TClient extends AppsScriptAuthRpc> =
  | { provider: "email"; input: Parameters<TClient["signUpEmail"]>[0] }
  | {
      provider: "appsScript";
      input: Parameters<TClient["signUpAppsScript"]>[0];
    };

function withToken<TResult extends { user: unknown; session: { id: string } }>(
  result: TResult,
) {
  return {
    ...result,
    token:
      "accessToken" in result && typeof result.accessToken === "string"
        ? result.accessToken
        : result.session.id,
  };
}

type RestoredUser<TClient extends AppsScriptAuthRpc> =
  NonNullable<Awaited<ReturnType<TClient["getSession"]>>> extends {
    user: infer TUser;
  }
    ? TUser
    : null;

export function appsScriptAuthRemote<TClient extends AppsScriptAuthRpc>({
  client,
  refreshClient,
}: {
  client: TClient;
  refreshClient?: JwtRefreshRpc;
}) {
  return {
    async signIn({ provider, input }: SignInInput<TClient>) {
      if (provider === "appsScript") {
        return withToken(
          (await client.signInAppsScript(input)) as Awaited<
            ReturnType<TClient["signInAppsScript"]>
          >,
        );
      }
      return withToken(
        (await client.signInEmail(input)) as Awaited<
          ReturnType<TClient["signInEmail"]>
        >,
      );
    },
    async signUp({ provider, input }: SignUpInput<TClient>) {
      if (provider === "appsScript") {
        return withToken(
          (await client.signUpAppsScript(input)) as Awaited<
            ReturnType<TClient["signUpAppsScript"]>
          >,
        );
      }
      return withToken(
        (await client.signUpEmail(input)) as Awaited<
          ReturnType<TClient["signUpEmail"]>
        >,
      );
    },
    async signOut(token: string): Promise<void> {
      if (refreshClient) await refreshClient.signOut({ refreshToken: token });
      else
        await (
          client.signOut as (input: { sessionId: string }) => Promise<unknown>
        )({ sessionId: token });
    },
    ...(refreshClient
      ? {
          async refreshToken(token: string) {
            const result = await refreshClient.refreshToken({
              refreshToken: token,
            });
            return {
              ...result,
              user: result.user as RestoredUser<TClient>,
              session: result.session as Awaited<
                ReturnType<TClient["getSession"]>
              > & {},
              token: result.accessToken,
            };
          },
        }
      : {}),
    async getSession(token: string) {
      const session = (await client.getSession({
        sessionId: token,
      })) as Awaited<ReturnType<TClient["getSession"]>>;
      return session === null
        ? null
        : {
            token: session.id,
            user: ("user" in session
              ? session.user
              : null) as RestoredUser<TClient>,
            session,
          };
    },
  };
}
