import { AuthError, AUTH_ERROR_CODES } from "../errors";
import { authPattern } from "../AuthPattern";
import { User } from "../domain/User";
import { AppsScriptIdentity } from "../identity/AppsScriptIdentity";
import type { AppsScriptAuthRepository } from "../storage/AppsScriptAuthRepository";
import type { Authentication } from "./Authentication";
import { resolveEnabled, type EnabledSetting } from "./resolveEnabled";

export type AppsScriptAuthenticationOptions = {
  enabled?: EnabledSetting;
  isSignupEnabled?: EnabledSetting;
};

export class AppsScriptAuthenticationConfig {
  private readonly enabledSetting: EnabledSetting;
  private readonly signupSetting: EnabledSetting;

  constructor({
    enabled = false,
    isSignupEnabled = true,
  }: AppsScriptAuthenticationOptions) {
    this.enabledSetting = enabled;
    this.signupSetting = isSignupEnabled;
  }

  public get enabled(): boolean {
    return resolveEnabled(this.enabledSetting);
  }

  public get isSignupEnabled(): boolean {
    return resolveEnabled(this.signupSetting);
  }

  public ensureSignInEnabled(): void {
    if (!this.enabled) {
      throw new Error("Apps Script authentication is disabled");
    }
  }

  public ensureSignUpEnabled(): void {
    this.ensureSignInEnabled();

    if (!this.isSignupEnabled) {
      throw new Error("Apps Script signup is disabled");
    }
  }
}

export type AppsScriptCredential = Record<string, never>;

export class AppsScriptAuthentication implements Authentication<AppsScriptCredential> {
  constructor(
    private readonly repository: AppsScriptAuthRepository,
    private readonly session: GoogleAppsScript.Base.Session,
  ) {}

  verify(__credential: AppsScriptCredential): User {
    const email = this.session.getActiveUser().getEmail();

    if (!email) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        message: "Invalid credentials",
      });
    }

    const account = this.repository.account.findByIdentity(
      authPattern.appsScript,
      email,
    );

    if (!account) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        message: "Invalid credentials",
      });
    }

    if (!(account.identity instanceof AppsScriptIdentity)) {
      throw new Error("Invalid identity");
    }

    const user = this.repository.user.find(account.userId);

    if (!user) {
      throw new Error("User not found");
    }

    return user;
  }
}
