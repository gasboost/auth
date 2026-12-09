import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it, vi } from "vitest";

import { authPattern } from "../../src/AuthPattern";
import {
  EmailPasswordAuthConfig,
  EmailPasswordAuthentication,
} from "../../src/authentication/EmailPasswordAuthentication";
import { Account } from "../../src/domain/Account";
import { Password } from "../../src/domain/Password";
import { User } from "../../src/domain/User";
import { AppsScriptIdentity } from "../../src/identity/AppsScriptIdentity";
import { EmailPasswordIdentity } from "../../src/identity/EmailPasswordIdentity";
import type { AppsScriptAuthRepository } from "../../src/storage/AppsScriptAuthRepository";

function createRepository({
  account = null,
  user = null,
}: {
  account?: Account | null;
  user?: User | null;
} = {}) {
  return {
    account: {
      findByIdentity: vi.fn().mockReturnValue(account),
    },
    user: {
      find: vi.fn().mockReturnValue(user),
      create: vi.fn(),
    },
    passwordCredential: {
      findByResetTokenHash: vi.fn().mockReturnValue(null),
      save: vi.fn(),
    },
  } satisfies AppsScriptAuthRepository;
}

function createConfig({
  pepper = "pepper",
  timeCost = 2,
}: {
  pepper?: string;
  timeCost?: number;
} = {}) {
  return new EmailPasswordAuthConfig({
    enabled: true,
    pepper,
    timeCost,
  });
}

describe("EmailPasswordAuthentication", () => {
  it("emailとpasswordが正しい場合はUserを返す", () => {
    const utilities = new NodeUtilities();
    const config = createConfig();

    const hashedPassword = new Password(
      "password",
      utilities,
      config.pepper,
    ).hash();

    const account = new Account({
      id: "account-1",
      userId: "user-1",
      identity: new EmailPasswordIdentity({
        accountId: "user@example.com",
        password: hashedPassword,
      }),
    });

    const user = new User({
      id: "user-1",
      name: "Taro",
      accounts: [account],
    });

    const repository = createRepository({
      account,
      user,
    });

    const authentication = new EmailPasswordAuthentication(
      repository,
      utilities,
      config,
    );

    const result = authentication.verify({
      email: "user@example.com",
      password: "password",
    });

    expect(result).toBe(user);

    expect(repository.account.findByIdentity).toHaveBeenCalledWith(
      authPattern.emailPassword,
      "user@example.com",
    );

    expect(repository.user.find).toHaveBeenCalledWith("user-1");
  });

  it("Accountが存在しない場合は失敗する", () => {
    const repository = createRepository();

    const authentication = new EmailPasswordAuthentication(
      repository,
      new NodeUtilities(),
      createConfig(),
    );

    expect(() =>
      authentication.verify({
        email: "user@example.com",
        password: "password",
      }),
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_CREDENTIALS",
        message: "Invalid credentials",
      }),
    );

    expect(repository.user.find).not.toHaveBeenCalled();
  });

  it("EmailPasswordIdentityではない場合は失敗する", () => {
    const account = new Account({
      id: "account-1",
      userId: "user-1",
      identity: new AppsScriptIdentity({
        googleAccountAddress: "user@example.com",
      }),
    });

    const repository = createRepository({
      account,
    });

    const authentication = new EmailPasswordAuthentication(
      repository,
      new NodeUtilities(),
      createConfig(),
    );

    expect(() =>
      authentication.verify({
        email: "user@example.com",
        password: "password",
      }),
    ).toThrow("Invalid identity");

    expect(repository.user.find).not.toHaveBeenCalled();
  });

  it("passwordが間違っている場合は失敗する", () => {
    const utilities = new NodeUtilities();
    const config = createConfig();

    const hashedPassword = new Password(
      "correct-password",
      utilities,
      config.pepper,
    ).hash();

    const account = new Account({
      id: "account-1",
      userId: "user-1",
      identity: new EmailPasswordIdentity({
        accountId: "user@example.com",
        password: hashedPassword,
      }),
    });

    const repository = createRepository({
      account,
    });

    const authentication = new EmailPasswordAuthentication(
      repository,
      utilities,
      config,
    );

    expect(() =>
      authentication.verify({
        email: "user@example.com",
        password: "wrong-password",
      }),
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_CREDENTIALS",
        message: "Invalid credentials",
      }),
    );

    expect(repository.user.find).not.toHaveBeenCalled();
  });

  it("pepperが異なる場合は失敗する", () => {
    const utilities = new NodeUtilities();

    const hashedPassword = new Password(
      "password",
      utilities,
      "correct-pepper",
    ).hash();

    const account = new Account({
      id: "account-1",
      userId: "user-1",
      identity: new EmailPasswordIdentity({
        accountId: "user@example.com",
        password: hashedPassword,
      }),
    });

    const repository = createRepository({
      account,
    });

    const authentication = new EmailPasswordAuthentication(
      repository,
      utilities,
      createConfig({
        pepper: "wrong-pepper",
      }),
    );

    expect(() =>
      authentication.verify({
        email: "user@example.com",
        password: "password",
      }),
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_CREDENTIALS",
        message: "Invalid credentials",
      }),
    );

    expect(repository.user.find).not.toHaveBeenCalled();
  });

  it("Userが存在しない場合は失敗する", () => {
    const utilities = new NodeUtilities();
    const config = createConfig();

    const hashedPassword = new Password(
      "password",
      utilities,
      config.pepper,
    ).hash();

    const account = new Account({
      id: "account-1",
      userId: "user-1",
      identity: new EmailPasswordIdentity({
        accountId: "user@example.com",
        password: hashedPassword,
      }),
    });

    const repository = createRepository({
      account,
      user: null,
    });

    const authentication = new EmailPasswordAuthentication(
      repository,
      utilities,
      config,
    );

    expect(() =>
      authentication.verify({
        email: "user@example.com",
        password: "password",
      }),
    ).toThrow("User not found");

    expect(repository.user.find).toHaveBeenCalledWith("user-1");
  });

  it("Account.idをsaltとしてpasswordを検証する", () => {
    const utilities = new NodeUtilities();
    const config = createConfig();

    const hashedPassword = new Password(
      "password",
      utilities,
      config.pepper,
    ).hash();

    const account = new Account({
      id: "account-1",
      userId: "user-1",
      identity: new EmailPasswordIdentity({
        accountId: "user@example.com",
        password: hashedPassword,
      }),
    });

    const user = new User({
      id: "user-1",
      name: "Taro",
      accounts: [account],
    });

    const repository = createRepository({
      account,
      user,
    });

    const authentication = new EmailPasswordAuthentication(
      repository,
      utilities,
      config,
    );

    expect(
      authentication.verify({
        email: "user@example.com",
        password: "password",
      }),
    ).toBe(user);
  });

  it("設定を変えても保存済みPHCのコストで認証できる", () => {
    const utilities = new NodeUtilities();

    const hashedPassword = new Password("password", utilities, "pepper", {
      timeCost: 3,
    }).hash();

    const account = new Account({
      id: "account-1",
      userId: "user-1",
      identity: new EmailPasswordIdentity({
        accountId: "user@example.com",
        password: hashedPassword,
      }),
    });

    const user = new User({ id: "user-1", name: "Taro", accounts: [account] });
    const repository = createRepository({ account, user });

    const authentication = new EmailPasswordAuthentication(
      repository,
      utilities,
      createConfig({
        timeCost: 2,
      }),
    );

    expect(
      authentication.verify({
        email: "user@example.com",
        password: "password",
      }),
    ).toBe(user);
  });
});
