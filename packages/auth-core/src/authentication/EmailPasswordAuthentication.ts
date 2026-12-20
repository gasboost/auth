import { AuthError, AUTH_ERROR_CODES } from "../errors";
import type { PasswordResetDelivery } from "../api/AppsScriptAuthPassword";
import { authPattern } from "../AuthPattern";
import {
  type Argon2Parameters,
  resolveArgon2Parameters,
} from "../crypto/Argon2Parameters";
import { Password } from "../domain/Password";
import type { User } from "../domain/User";
import { EmailPasswordIdentity } from "../identity/EmailPasswordIdentity";
import type { AppsScriptAuthRepository } from "../storage/AppsScriptAuthRepository";
import type { Authentication } from "./Authentication";
import { resolveEnabled, type EnabledSetting } from "./resolveEnabled";

export type EmailPasswordAuthOptions = Partial<Argon2Parameters> & {
  enabled?: EnabledSetting;
  isSignupEnabled?: EnabledSetting;
  pepper: string;
  passwordReset?: {
    delivery: PasswordResetDelivery;
    expiresIn?: number;
  };
};
export class EmailPasswordAuthConfig {
  private readonly enabledSetting: EnabledSetting;
  private readonly signupSetting: EnabledSetting;
  public readonly pepper: string;
  public readonly argon2: Readonly<Argon2Parameters>;
  public readonly passwordReset?: {
    delivery: PasswordResetDelivery;
    expiresIn?: number;
  };

  constructor({
    enabled = false,
    isSignupEnabled = true,
    pepper,
    passwordReset,
    ...argon2
  }: EmailPasswordAuthOptions) {
    if (enabled === true && !pepper.trim()) {
      throw new Error(
        "Pepper is required when email and password authentication is enabled",
      );
    }

    this.enabledSetting = enabled;
    this.signupSetting = isSignupEnabled;
    this.pepper = pepper;
    this.argon2 = resolveArgon2Parameters(argon2);
    this.passwordReset = passwordReset;
  }

  public get enabled(): boolean {
    const enabled = resolveEnabled(this.enabledSetting);
    if (enabled) this.ensurePepper();
    return enabled;
  }

  public get isSignupEnabled(): boolean {
    return resolveEnabled(this.signupSetting);
  }

  private ensurePepper(): void {
    if (!this.pepper.trim()) {
      throw new Error(
        "Pepper is required when email and password authentication is enabled",
      );
    }
  }

  public ensureSignInEnabled(): void {
    if (!this.enabled) {
      throw new Error("Email and password authentication is disabled");
    }
  }

  public ensureSignUpEnabled(): void {
    this.ensureSignInEnabled();

    if (!this.isSignupEnabled) {
      throw new Error("Email and password signup is disabled");
    }
  }

  public createPassword(
    value: string,
    utilities: GoogleAppsScript.Utilities.Utilities,
  ): Password {
    this.ensurePepper();
    return new Password(value, utilities, this.pepper, this.argon2);
  }

  public ensurePasswordResetEnabled(): void {
    if (!this.passwordReset) {
      throw new Error("Password reset is not enabled");
    }
  }
}

export interface EmailPasswordCredential {
  readonly email: string;
  readonly password: string;
}

export class EmailPasswordAuthentication implements Authentication<EmailPasswordCredential> {
  constructor(
    private readonly repository: AppsScriptAuthRepository,
    private readonly utilities: GoogleAppsScript.Utilities.Utilities,
    private readonly config: EmailPasswordAuthConfig,
  ) {}

  verify(credential: EmailPasswordCredential): User {
    const account = this.repository.account.findByIdentity(
      authPattern.emailPassword,
      credential.email,
    );

    if (!account) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        message: "Invalid credentials",
      });
    }

    if (!(account.identity instanceof EmailPasswordIdentity)) {
      throw new Error("Invalid identity");
    }

    const password = this.config.createPassword(
      credential.password,
      this.utilities,
    );

    if (!account.identity.verify(password)) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        message: "Invalid credentials",
      });
    }

    const user = this.repository.user.find(account.userId);

    if (!user) {
      throw new Error("User not found");
    }

    return user;
  }
}
