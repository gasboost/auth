import type { AppsScriptAuth } from "@gasboost/auth";

export type AuthSession = NonNullable<
  ReturnType<AppsScriptAuth["session"]["get"]>
>;

export type AuthState = {
  session: AuthSession;
};
