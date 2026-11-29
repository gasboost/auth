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

export type EmailPasswordAuthOptions = Partial<Argon2Parameters> & {
  enabled?: boolean;
  isSignupEnabled?: boolean;
  pepper: string;
  passwordReset?: {
    delivery: PasswordResetDelivery;
    expiresIn?: number;
  };
};
export class EmailPasswordAuthConfig {
  public readonly enabled: boolean;
  public readonly isSignupEnabled: boolean;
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
    if (enabled && !pepper.trim()) {
      throw new Error(
        "Pepper is required when email and password authentication is enabled",
      );
    }

    this.enabled = enabled;
    this.isSignupEnabled = isSignupEnabled;
    this.pepper = pepper;
    this.argon2 = resolveArgon2Parameters(argon2);
    this.passwordReset = passwordReset;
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

  async verify(credential: EmailPasswordCredential): Promise<User> {
    const account = await this.repository.account.findByIdentity(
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

    if (!(await account.identity.verify(password))) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        message: "Invalid credentials",
      });
    }

    const user = await this.repository.user.find(account.userId);

    if (!user) {
      throw new Error("User not found");
    }

    return user;
  }
}
