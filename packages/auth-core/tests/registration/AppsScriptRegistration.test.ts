import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it, vi } from "vitest";

import { authPattern } from "../../src/AuthPattern";
import type { Account } from "../../src/domain/Account";
import type { User } from "../../src/domain/User";
import { AppsScriptIdentity } from "../../src/identity/AppsScriptIdentity";
import { AppsScriptRegistration } from "../../src/registration/AppsScriptRegistration";
import type { AppsScriptAuthRepository } from "../../src/storage/AppsScriptAuthRepository";

function createRepository({
  account = null,
}: {
  account?: Account | null;
} = {}) {
  return {
    account: {
      findByIdentity: vi.fn().mockReturnValue(account),
    },
    user: {
      find: vi.fn(),
      create: vi.fn((user: User) => user),
    },
    passwordCredential: {
      findByResetTokenHash: vi.fn().mockReturnValue(null),
      save: vi.fn(),
    },
  } satisfies AppsScriptAuthRepository;
}

describe("AppsScriptRegistration", () => {
  it("指定メールからUserとAccountを生成して保存する", () => {
    const repository = createRepository();
    const utilities = new NodeUtilities();

    const registration = new AppsScriptRegistration(utilities, repository);

    const user = registration.register({
      name: "Taro",
      email: "user@example.com",
    });

    expect(user.name).toBe("Taro");
    expect(user.accounts).toHaveLength(1);

    const account = user.accounts[0];

    expect(account.userId).toBe(user.id);
    expect(account.identity).toBeInstanceOf(AppsScriptIdentity);
    expect(account.identity.accountId).toBe("user@example.com");

    expect(repository.account.findByIdentity).toHaveBeenCalledWith(
      authPattern.appsScript,
      "user@example.com",
    );

    expect(repository.user.create).toHaveBeenCalledWith(user);
  });

  it("同じApps Script identityが既に存在する場合は拒否する", () => {
    const existingAccount = {
      id: "account-1",
      userId: "user-1",
      identity: new AppsScriptIdentity({
        googleAccountAddress: "user@example.com",
      }),
    } as Account;

    const repository = createRepository({
      account: existingAccount,
    });

    const registration = new AppsScriptRegistration(
      new NodeUtilities(),
      repository,
    );

    expect(() =>
      registration.register({
        name: "Taro",
        email: "user@example.com",
      }),
    ).toThrow("Registration failed");

    expect(repository.account.findByIdentity).toHaveBeenCalledWith(
      authPattern.appsScript,
      "user@example.com",
    );

    expect(repository.user.create).not.toHaveBeenCalled();
  });

  it("identityの重複確認はappsScript providerに限定する", () => {
    const repository = createRepository();

    const registration = new AppsScriptRegistration(
      new NodeUtilities(),
      repository,
    );

    registration.register({
      name: "Taro",
      email: "user@example.com",
    });

    expect(repository.account.findByIdentity).toHaveBeenCalledWith(
      authPattern.appsScript,
      "user@example.com",
    );
  });

  it("入力emailが空の場合はRepositoryを触らず失敗する", () => {
    const repository = createRepository();

    const registration = new AppsScriptRegistration(
      new NodeUtilities(),
      repository,
    );

    expect(() =>
      registration.register({
        name: "Taro",
        email: "",
      }),
    ).toThrow("Email is required");

    expect(repository.account.findByIdentity).not.toHaveBeenCalled();

    expect(repository.user.create).not.toHaveBeenCalled();
  });
});
