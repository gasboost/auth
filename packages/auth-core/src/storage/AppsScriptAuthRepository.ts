import type { AuthPattern } from "../AuthPattern";
import { Account } from "../domain/Account";
import type { PasswordCredential } from "../domain/PasswordCredential";
import type { User } from "../domain/User";

import type { PatRepository } from "./PatRepository";

export interface AppsScriptAuthRepository {
  pat?: PatRepository;

  account: {
    /** Create an account for an existing user. Reject identity, ID and provider duplicates atomically. */
    create?: (account: Account) => Account;
    findByIdentity(provider: AuthPattern, identifier: string): Account | null;
  };

  user: {
    find: (id: string) => User | null;
    create: (user: User) => User;
  };

  passwordCredential: {
    findByResetTokenHash(tokenHash: string): PasswordCredential | null;
    save(credential: PasswordCredential): undefined;
  };
}
