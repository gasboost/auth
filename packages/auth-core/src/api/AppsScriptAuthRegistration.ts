import type { AppsScriptAuthenticationConfig } from "../authentication/AppsScriptAuthentication";
import type { EmailPasswordAuthConfig } from "../authentication/EmailPasswordAuthentication";
import { UserDTO } from "../dto/UserDTO";
import {
  AppsScriptRegistration,
  type AppsScriptRegistrationInput,
} from "../registration/AppsScriptRegistration";
import {
  EmailPasswordRegistration,
  type EmailPasswordRegistrationInput,
} from "../registration/EmailPasswordRegistration";
import type { AppsScriptAuthRepository } from "../storage/AppsScriptAuthRepository";

export class AppsScriptAuthRegistration {
  private readonly emailPasswordRegistration?: EmailPasswordRegistration;
  private readonly appsScriptRegistration?: AppsScriptRegistration;
  private readonly emailPasswordConfig?: EmailPasswordAuthConfig;
  private readonly appsScriptConfig?: AppsScriptAuthenticationConfig;

  public readonly methods: {
    readonly emailPassword: boolean;
    readonly appsScript: boolean;
  };

  constructor({
    emailPassword,
    appsScript,
    repository,
    utilities,
  }: {
    emailPassword?: EmailPasswordAuthConfig;
    appsScript?: AppsScriptAuthenticationConfig;
    repository: AppsScriptAuthRepository;
    utilities: GoogleAppsScript.Utilities.Utilities;
  }) {
    this.emailPasswordConfig = emailPassword;
    this.appsScriptConfig = appsScript;
    this.methods = Object.freeze({
      get emailPassword() {
        return emailPassword?.enabled ?? false;
      },
      get appsScript() {
        return appsScript?.enabled ?? false;
      },
    });
    if (emailPassword) {
      this.emailPasswordRegistration = new EmailPasswordRegistration(
        repository,
        utilities,
        emailPassword,
      );
    }

    if (appsScript) {
      this.appsScriptRegistration = new AppsScriptRegistration(
        utilities,
        repository,
      );
    }
  }

  email(input: EmailPasswordRegistrationInput): UserDTO {
    this.emailPasswordConfig?.ensureSignInEnabled();
    if (!this.emailPasswordRegistration) {
      throw new Error("Email and password authentication is disabled");
    }

    return new UserDTO(this.emailPasswordRegistration.register(input));
  }

  appsScript(input: AppsScriptRegistrationInput): UserDTO {
    this.appsScriptConfig?.ensureSignInEnabled();
    if (!this.appsScriptRegistration) {
      throw new Error("Apps Script authentication is disabled");
    }

    return new UserDTO(this.appsScriptRegistration.register(input));
  }
}
