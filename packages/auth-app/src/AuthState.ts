import type { AppsScriptAuth, PatDTO } from "@gasboost/auth";

export type AuthSession = NonNullable<
  ReturnType<AppsScriptAuth["session"]["get"]>
>;

export type AuthPrincipal = {
  userId: string;
  permissions: readonly string[] | null;
};

export type AuthState = {
  principal: AuthPrincipal;
};

export type SessionAuthState = AuthState & { session: AuthSession };
export type PatAuthState = AuthState & { pat: PatDTO };
