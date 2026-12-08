import { AuthError, AUTH_ERROR_CODES } from "../errors";
import type { EmailPasswordAuthConfig } from "../authentication/EmailPasswordAuthentication";
import { authPattern } from "../AuthPattern";
import { Account } from "../domain/Account";
import { User } from "../domain/User";
import { EmailPasswordIdentity } from "../identity/EmailPasswordIdentity";
import type { AppsScriptAuthRepository } from "../storage/AppsScriptAuthRepository";
import type { Registration } from "./Registration";

export interface EmailPasswordRegistrationInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

export class EmailPasswordRegistration implements Registration<EmailPasswordRegistrationInput> {
  constructor(
    private readonly repository: AppsScriptAuthRepository,
    private readonly utilities: GoogleAppsScript.Utilities.Utilities,
    private readonly config: EmailPasswordAuthConfig,
  ) {}

  register(input: EmailPasswordRegistrationInput): User {
    const existingAccount = this.repository.account.findByIdentity(
      authPattern.emailPassword,
      input.email,
    );

    if (existingAccount) {
      throw new AuthError({
        code: AUTH_ERROR_CODES.REGISTRATION_FAILED,
        message: "Registration failed",
      });
    }

    const userId = this.utilities.getUuid();
    const accountId = this.utilities.getUuid();

    const password = this.config.createPassword(input.password, this.utilities);

    const hashedPassword = password.hash();

    const identity = new EmailPasswordIdentity({
      accountId: input.email,
      password: hashedPassword,
    });

    const account = new Account({
      id: accountId,
      userId,
      identity,
    });

    const user = new User({
      id: userId,
      name: input.name,
      accounts: [account],
    });

    this.repository.user.create(user);

    return user;
  }
}
