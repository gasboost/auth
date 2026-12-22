import type { AppsScriptAuth, JwtOptions } from "@gasboost/auth";

type EmailPasswordOptions = ConstructorParameters<
  typeof AppsScriptAuth
>[0]["emailPassword"];

type EnabledEmailPasswordOptions = NonNullable<EmailPasswordOptions> & {
  passwordReset: NonNullable<
    NonNullable<EmailPasswordOptions>["passwordReset"]
  >;
};

type PasswordApi = NonNullable<
  AppsScriptAuth<EnabledEmailPasswordOptions>["password"]
>;

type Auth<
  TEmailPassword extends EmailPasswordOptions,
  THookResult,
  TData = never,
  TJwt extends JwtOptions | undefined = undefined,
> = AppsScriptAuth<
  TEmailPassword,
  THookResult,
  TData,
  { enabled: boolean } | undefined,
  TJwt
>;

type BaseHandlers<
  TEmailPassword extends EmailPasswordOptions,
  THookResult,
  TData,
  TJwt extends JwtOptions | undefined = undefined,
> = {
  signInEmail: Auth<
    TEmailPassword,
    THookResult,
    TData,
    TJwt
  >["signIn"]["email"];

  signInAppsScript: Auth<
    TEmailPassword,
    THookResult,
    TData,
    TJwt
  >["signIn"]["appsScript"];

  signUpEmail: Auth<
    TEmailPassword,
    THookResult,
    TData,
    TJwt
  >["signUp"]["email"];

  signUpAppsScript: Auth<
    TEmailPassword,
    THookResult,
    TData,
    TJwt
  >["signUp"]["appsScript"];

  getSession: (input: {
    sessionId: Parameters<
      Auth<TEmailPassword, THookResult, TData, TJwt>["session"]["getWithUser"]
    >[0];
  }) => ReturnType<
    Auth<TEmailPassword, THookResult, TData, TJwt>["session"]["getWithUser"]
  >;

  signOut: (input: {
    sessionId: Parameters<
      Auth<TEmailPassword, THookResult, TData, TJwt>["signOut"]["execute"]
    >[0];
  }) => null;
};

type PasswordHandlers = {
  forgotPassword: (input: Parameters<PasswordApi["forgot"]>[0]) => null;
  resetPassword: (input: Parameters<PasswordApi["reset"]>[0]) => null;
};

export type AuthHandlers<
  TEmailPassword extends EmailPasswordOptions,
  THookResult,
  TData = never,
  TJwt extends JwtOptions | undefined = undefined,
> = Omit<BaseHandlers<TEmailPassword, THookResult, TData, TJwt>, "signOut"> &
  (TEmailPassword extends {
    passwordReset: unknown;
  }
    ? PasswordHandlers
    : Record<never, never>) &
  (TJwt extends JwtOptions
    ? {
        refreshToken: (input: {
          refreshToken: string;
        }) => ReturnType<
          NonNullable<
            Auth<TEmailPassword, THookResult, TData, TJwt>["refresh"]
          >["refresh"]
        >;
        signOut: (input: { refreshToken: string }) => null;
      }
    : Pick<BaseHandlers<TEmailPassword, THookResult, TData, TJwt>, "signOut">);

export function handlers<
  TEmailPassword extends EmailPasswordOptions,
  THookResult,
  TData = never,
  const TJwt extends JwtOptions | undefined = undefined,
>(
  auth: AppsScriptAuth<
    TEmailPassword,
    THookResult,
    TData,
    { enabled: boolean } | undefined,
    TJwt
  >,
): AuthHandlers<TEmailPassword, THookResult, TData, TJwt> {
  const baseHandlers: BaseHandlers<TEmailPassword, THookResult, TData, TJwt> = {
    signInEmail: auth.signIn.email,
    signInAppsScript: auth.signIn.appsScript,
    signUpEmail: auth.signUp.email,
    signUpAppsScript: auth.signUp.appsScript,

    getSession: ({ sessionId }) =>
      auth.refresh ? null : auth.session.getWithUser(sessionId),

    signOut: ({ sessionId }) => {
      if (!auth.refresh) auth.signOut.execute(sessionId);
      return null;
    },
  };

  const jwtHandlers = auth.refresh
    ? {
        refreshToken: ({ refreshToken }: { refreshToken: string }) =>
          auth.refresh!.refresh(refreshToken),
        signOut: ({ refreshToken }: { refreshToken: string }) => {
          auth.refresh!.revoke(refreshToken);
          return null;
        },
      }
    : {};

  const password = auth.password as PasswordApi | undefined;

  if (password === undefined) {
    return { ...baseHandlers, ...jwtHandlers } as unknown as AuthHandlers<
      TEmailPassword,
      THookResult,
      TData,
      TJwt
    >;
  }

  return {
    ...baseHandlers,
    ...jwtHandlers,
    forgotPassword: (input: Parameters<PasswordApi["forgot"]>[0]) => {
      password.forgot(input);
      return null;
    },
    resetPassword: (input: Parameters<PasswordApi["reset"]>[0]) => {
      password.reset(input);
      return null;
    },
  } as unknown as AuthHandlers<TEmailPassword, THookResult, TData, TJwt>;
}
