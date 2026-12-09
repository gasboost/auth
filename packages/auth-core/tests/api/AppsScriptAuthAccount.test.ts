import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it, vi } from "vitest";
import {
  AppsScriptAuthAccount,
  type AddAccountInput,
} from "../../src/api/AppsScriptAuthAccount";
import { AppsScriptAuthenticationConfig } from "../../src/authentication/AppsScriptAuthentication";
import { EmailPasswordAuthConfig } from "../../src/authentication/EmailPasswordAuthentication";
import { Account } from "../../src/domain/Account";
import { Password } from "../../src/domain/Password";
import { User } from "../../src/domain/User";
import { AppsScriptIdentity } from "../../src/identity/AppsScriptIdentity";
import { EmailPasswordIdentity } from "../../src/identity/EmailPasswordIdentity";
import type { AppsScriptAuthRepository } from "../../src/storage/AppsScriptAuthRepository";

function setup(enabled = true) {
  const user = new User({ id: "user", name: "Existing", accounts: [] });
  const repository = {
    account: {
      findByIdentity: vi
        .fn<(provider: string, email: string) => Account | null>()
        .mockReturnValue(null),
      create: vi.fn((account: Account) => account),
    },
    user: { find: vi.fn().mockReturnValue(user), create: vi.fn() },
    passwordCredential: { findByResetTokenHash: vi.fn(), save: vi.fn() },
  } satisfies AppsScriptAuthRepository;
  const utilities = new NodeUtilities();
  const config = {
    repository,
    utilities,
    emailPassword: new EmailPasswordAuthConfig({
      enabled,
      isSignupEnabled: false,
      pepper: "pepper",
    }),
    appsScript: new AppsScriptAuthenticationConfig({
      enabled,
      isSignupEnabled: false,
    }),
  };
  return {
    repository,
    user,
    utilities,
    config,
    api: new AppsScriptAuthAccount(config),
  };
}
const inputs: AddAccountInput[] = [
  { provider: "appsScript", email: "admin@example.com" },
  { provider: "emailPassword", email: "admin@example.com", password: "secret" },
];
describe("account.add", () => {
  it.each(inputs)(
    "adds $provider without creating a User or requiring signup",
    (input) => {
      const { api, repository, user, utilities } = setup();
      const account = api.add(user.id, input);
      expect(account.userId).toBe(user.id);
      expect(account.providerName).toBe(input.provider);
      expect(account.accountId).toBe(input.email);
      const stored = repository.account.create.mock.calls[0][0];
      expect(stored).toBeInstanceOf(Account);
      expect(stored.id).toBe(account.id);
      expect(account).not.toHaveProperty("identity");
      expect(repository.user.create).not.toHaveBeenCalled();
      expect(user.accounts).toEqual([]);
      if (stored.identity instanceof EmailPasswordIdentity) {
        expect(stored.identity.password.value).not.toBe("secret");
        expect(
          stored.identity.password.verify(
            new Password("secret", utilities, "pepper"),
          ),
        ).toBe(true);
      }
    },
  );
  it.each(inputs)(
    "rejects disabled $provider before repository access",
    (input) => {
      const { api, repository } = setup(false);
      expect(() => api.add("user", input)).toThrow("disabled");
      expect(repository.user.find).not.toHaveBeenCalled();
      expect(repository.account.create).not.toHaveBeenCalled();
    },
  );
  it("rejects an unconfigured provider", () => {
    const { config, repository } = setup();
    const api = new AppsScriptAuthAccount({
      ...config,
      appsScript: undefined,
      emailPassword: undefined,
    });
    for (const input of inputs)
      expect(() => api.add("user", input)).toThrow("disabled");
    expect(repository.account.create).not.toHaveBeenCalled();
  });
  it("rejects a missing or mismatched user", () => {
    const { api, repository } = setup();
    repository.user.find.mockReturnValueOnce(null);
    expect(() => api.add("missing", inputs[0])).toThrow("User not found");
    expect(() => api.add("other", inputs[0])).toThrow("User not found");
    expect(repository.account.create).not.toHaveBeenCalled();
  });
  it.each(["user", "other"])(
    "rejects identity already owned by %s",
    (owner) => {
      const { api, repository } = setup();
      repository.account.findByIdentity.mockReturnValue(
        new Account({
          id: "existing",
          userId: owner,
          identity: new AppsScriptIdentity({
            googleAccountAddress: inputs[0].email,
          }),
        }),
      );
      expect(() => api.add("user", inputs[0])).toThrow(
        "Account already registered",
      );
      expect(repository.account.create).not.toHaveBeenCalled();
    },
  );
  it("rejects a second account of the same provider with another email", () => {
    const { api, repository, user } = setup();
    user.accounts.push(
      new Account({
        id: "existing",
        userId: user.id,
        identity: new AppsScriptIdentity({
          googleAccountAddress: "old@example.com",
        }),
      }),
    );
    expect(() => api.add(user.id, inputs[0])).toThrow("already has an account");
    expect(repository.account.create).not.toHaveBeenCalled();
  });
  it("requires repository support only when account.add is called", () => {
    const { config, repository } = setup();
    const api = new AppsScriptAuthAccount({
      ...config,
      repository: {
        ...repository,
        account: { findByIdentity: repository.account.findByIdentity },
      },
    });
    expect(() => api.add("user", inputs[0])).toThrow("account.create");
    expect(repository.user.find).not.toHaveBeenCalled();
  });
  it.each(["", " "])("rejects empty input %j before writes", (value) => {
    const { api, repository } = setup();
    expect(() => api.add(value, inputs[0])).toThrow("required");
    expect(() => api.add("user", { ...inputs[0], email: value })).toThrow(
      "required",
    );
    expect(repository.account.create).not.toHaveBeenCalled();
  });
  it("propagates persistence failures", () => {
    const { api, repository } = setup();
    repository.account.create.mockImplementation(() => {
      throw new Error("write failed");
    });
    expect(() => api.add("user", inputs[0])).toThrow("write failed");
  });
});
