import {
  TrustedClientVerifier,
  type TrustedClient,
} from "./api/TrustedClientVerifier";
import type { UserDataProvider } from "./api/UserData";
import { AppsScriptAuthAccount } from "./api/AppsScriptAuthAccount";
import { AppsScriptAuthPat } from "./api/AppsScriptAuthPat";
import { AppsScriptAuthPassword } from "./api/AppsScriptAuthPassword";
import { AppsScriptAuthRegistration } from "./api/AppsScriptAuthRegistration";
import { AppsScriptAuthSession } from "./api/AppsScriptAuthSession";
import { AppsScriptAuthSignIn } from "./api/AppsScriptAuthSignIn";
import { AppsScriptAuthSignOut } from "./api/AppsScriptAuthSignOut";
import { AppsScriptAuthSignUp } from "./api/AppsScriptAuthSignUp";
import {
  type AppsScriptAuthenticationOptions,
  AppsScriptAuthenticationConfig,
} from "./authentication/AppsScriptAuthentication";
import {
  type EmailPasswordAuthOptions,
  EmailPasswordAuthConfig,
} from "./authentication/EmailPasswordAuthentication";
import type { SessionStorageType } from "./factory/sessionStorageFactory";
import { sessionStorageFactory } from "./factory/sessionStorageFactory";
import type { AuthHooks } from "./hooks/AuthHooks";
import { AppsScriptAuthRepository } from "./storage/AppsScriptAuthRepository";
import { JwtService, type JwtOptions } from "./jwt/JwtService";
import { RefreshService } from "./jwt/RefreshService";
import type { AppsScriptSessionStorage } from "./storage/AppsScriptSessionStorage";

type SessionConfig = {
  /** Session duration in milliseconds. Defaults to 20 minutes. */
  expiresIn?: number;
} & (
  | { storageType: SessionStorageType; storage?: never }
  | { storage: AppsScriptSessionStorage; storageType?: never }
);

type AppsScriptRuntime = {
  utilities: GoogleAppsScript.Utilities.Utilities;
  session: GoogleAppsScript.Base.Session;
  cacheService: GoogleAppsScript.Cache.CacheService;
  propertiesService: GoogleAppsScript.Properties.PropertiesService;
  lockService?: GoogleAppsScript.Lock.LockService;
};

type PatOptions = { enabled: boolean };

type AppsScriptAuthConfig<
  TEmailPassword extends EmailPasswordAuthOptions | undefined = undefined,
  THookResult = undefined,
  TData = never,
  TPat extends PatOptions | undefined = PatOptions | undefined,
  TJwt extends JwtOptions | undefined = JwtOptions | undefined,
> = {
  repository: AppsScriptAuthRepository;
  session: SessionConfig;
  runtime: AppsScriptRuntime;
  emailPassword?: TEmailPassword;
  appsScript?: AppsScriptAuthenticationOptions;
  hooks?: AuthHooks<THookResult>;
  user?: { data: UserDataProvider<TData> };
  pat?: TPat;
  trustedClients?: readonly TrustedClient[];
  jwt?: TJwt;
};

type AppsScriptAuthPasswordApi<TEmailPassword> = TEmailPassword extends {
  passwordReset: unknown;
}
  ? AppsScriptAuthPassword
  : undefined;

type PatApiForEnabled<TEnabled extends boolean> = TEnabled extends true
  ? AppsScriptAuthPat
  : undefined;

type PatApi<TPat> = TPat extends PatOptions
  ? PatApiForEnabled<TPat["enabled"]>
  : undefined;

type JwtMethods<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (
        ...args: A
      ) => R & { readonly accessToken: string; readonly refreshToken: string }
    : T[K];
};

export class AppsScriptAuth<
  TEmailPassword extends EmailPasswordAuthOptions | undefined = undefined,
  THookResult = undefined,
  TData = never,
  const TPat extends PatOptions | undefined = PatOptions | undefined,
  const TJwt extends JwtOptions | undefined = undefined,
> {
  public readonly signIn: TJwt extends JwtOptions
    ? JwtMethods<AppsScriptAuthSignIn<THookResult, TData>>
    : AppsScriptAuthSignIn<THookResult, TData>;

  public readonly signUp: TJwt extends JwtOptions
    ? JwtMethods<AppsScriptAuthSignUp<THookResult, TData>>
    : AppsScriptAuthSignUp<THookResult, TData>;

  public readonly session: AppsScriptAuthSession<TData>;

  public readonly signOut: AppsScriptAuthSignOut;

  public readonly password: AppsScriptAuthPasswordApi<TEmailPassword>;

  public readonly registration: AppsScriptAuthRegistration;

  public readonly account: AppsScriptAuthAccount;

  public readonly trustedClient: TrustedClientVerifier;

  public readonly pat: PatApi<TPat>;
  /** Present only when JWT mode is configured. */
  public readonly jwt: TJwt extends JwtOptions ? JwtService : undefined;
  public readonly refresh: TJwt extends JwtOptions
    ? RefreshService<TData>
    : undefined;

  constructor({
    repository,
    session,
    runtime,
    emailPassword,
    appsScript,
    hooks,
    user,
    pat,
    trustedClients = [],
    jwt,
  }: AppsScriptAuthConfig<TEmailPassword, THookResult, TData, TPat, TJwt>) {
    this.trustedClient = new TrustedClientVerifier(
      trustedClients,
      runtime.utilities,
    );

    if (pat?.enabled && !repository.pat) {
      throw new Error("PAT authentication requires a PAT repository");
    }
    this.pat = (
      pat?.enabled && repository.pat
        ? new AppsScriptAuthPat(
            repository.pat,
            repository.user,
            runtime.utilities,
          )
        : undefined
    ) as PatApi<TPat>;

    const sessionStorage =
      session.storage ??
      sessionStorageFactory(session.storageType!, {
        cacheService: runtime.cacheService,
        propertiesService: runtime.propertiesService,
      });

    const expiresIn = session.expiresIn ?? 60 * 20 * 1000;
    if (jwt && (!Number.isSafeInteger(expiresIn) || expiresIn < 1000))
      throw new Error("Invalid session TTL");
    if (
      jwt &&
      !session.storage &&
      session.storageType === "cache" &&
      expiresIn > 6 * 60 * 60 * 1000
    ) {
      throw new Error("CacheService sessions cannot exceed six hours");
    }
    if (jwt && !runtime.lockService)
      throw new Error("JWT refresh requires LockService");
    this.jwt = (
      jwt ? new JwtService(jwt, runtime.utilities) : undefined
    ) as typeof this.jwt;
    this.refresh = (
      this.jwt && runtime.lockService
        ? new RefreshService(
            this.jwt,
            sessionStorage,
            repository,
            user?.data,
            runtime.utilities,
            runtime.lockService,
            expiresIn,
          )
        : undefined
    ) as typeof this.refresh;

    const emailPasswordConfig = emailPassword
      ? new EmailPasswordAuthConfig(emailPassword)
      : undefined;

    const appsScriptConfig = appsScript
      ? new AppsScriptAuthenticationConfig(appsScript)
      : undefined;

    const signIn = new AppsScriptAuthSignIn<THookResult, TData>({
      sessionStorage,
      userData: user?.data,
      repository,
      emailPassword: emailPasswordConfig,
      appsScript: appsScriptConfig,
      utilities: runtime.utilities,
      session: runtime.session,
      expiresIn,
      ...(hooks?.afterSignIn
        ? {
            afterSignIn: hooks.afterSignIn,
          }
        : {}),
    });

    const signUp = new AppsScriptAuthSignUp<THookResult, TData>({
      afterSignIn: hooks?.afterSignIn,
      sessionStorage,
      userData: user?.data,
      expiresIn,
      repository,
      emailPassword: emailPasswordConfig,
      appsScript: appsScriptConfig,
      utilities: runtime.utilities,
      session: runtime.session,
    });

    this.session = new AppsScriptAuthSession<TData>({
      repository,
      sessionStorage,
      userData: user?.data,
    });

    this.signOut = new AppsScriptAuthSignOut(sessionStorage);

    if (this.refresh) {
      const refresh = this.refresh;
      const withTokens = <T extends { session: { id: string } }>(result: T) => {
        try {
          return { ...result, ...refresh.issue(result.session.id) };
        } catch (error) {
          try {
            sessionStorage.delete(result.session.id);
          } catch {
            /* Preserve issue error. */
          }
          throw error;
        }
      };
      const signInEmail = signIn.email;
      const signInAppsScript = signIn.appsScript;
      const signUpEmail = signUp.email;
      const signUpAppsScript = signUp.appsScript;
      signIn.email = (credential) => {
        const result = signInEmail(credential);
        return withTokens(result);
      };
      signIn.appsScript = (credential) => {
        const result = signInAppsScript(credential);
        return withTokens(result);
      };
      signUp.email = (input) => {
        const result = signUpEmail(input);
        return withTokens(result);
      };
      signUp.appsScript = (input) => {
        const result = signUpAppsScript(input);
        return withTokens(result);
      };
    }

    this.signIn = signIn as typeof this.signIn;
    this.signUp = signUp as typeof this.signUp;

    this.password = (
      emailPasswordConfig?.passwordReset
        ? new AppsScriptAuthPassword({
            repository,
            utilities: runtime.utilities,
            emailPassword: emailPasswordConfig,
          })
        : undefined
    ) as AppsScriptAuthPasswordApi<TEmailPassword>;

    this.account = new AppsScriptAuthAccount({
      emailPassword: emailPasswordConfig,
      appsScript: appsScriptConfig,
      repository,
      utilities: runtime.utilities,
    });

    this.registration = new AppsScriptAuthRegistration({
      emailPassword: emailPasswordConfig,
      appsScript: appsScriptConfig,
      repository,
      utilities: runtime.utilities,
    });
  }
}
