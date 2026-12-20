import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it, vi } from "vitest";

import { AppsScriptAuthRegistration } from "../../src/api/AppsScriptAuthRegistration";
import { AppsScriptAuthenticationConfig } from "../../src/authentication/AppsScriptAuthentication";
import { EmailPasswordAuthConfig } from "../../src/authentication/EmailPasswordAuthentication";
import { authPattern } from "../../src/AuthPattern";
import { User } from "../../src/domain/User";
import { UserDTO } from "../../src/dto/UserDTO";
import { AppsScriptIdentity } from "../../src/identity/AppsScriptIdentity";
import { EmailPasswordIdentity } from "../../src/identity/EmailPasswordIdentity";
import type { AppsScriptAuthRepository } from "../../src/storage/AppsScriptAuthRepository";

function createRepository() {
  return {
    account: {
      findByIdentity: vi.fn().mockReturnValue(null),
    },
    user: {
      find: vi.fn().mockReturnValue(null),
      create: vi.fn((user: User) => user),
    },
    passwordCredential: {
      findByResetTokenHash: vi.fn().mockReturnValue(null),
      save: vi.fn(),
    },
  } satisfies AppsScriptAuthRepository;
}

function createRegistration({
  repository = createRepository(),
  emailPassword = new EmailPasswordAuthConfig({
    enabled: true,
    isSignupEnabled: false,
    pepper: "pepper",
  }),
  appsScript = new AppsScriptAuthenticationConfig({
    enabled: true,
    isSignupEnabled: false,
  }),
}: {
  repository?: ReturnType<typeof createRepository>;
  emailPassword?: EmailPasswordAuthConfig;
  appsScript?: AppsScriptAuthenticationConfig;
} = {}) {
  return new AppsScriptAuthRegistration({
    repository,
    emailPassword,
    appsScript,
    utilities: new NodeUtilities(),
  });
}

describe("AppsScriptAuthRegistration", () => {
  it("methods と登録は現在の設定を評価し、構築時には評価しない", () => {
    let enabled = false;
    const provider = vi.fn(() => enabled);
    const repository = createRepository();
    const registration = createRegistration({
      repository,
      emailPassword: new EmailPasswordAuthConfig({
        enabled: provider,
        pepper: "pepper",
      }),
      appsScript: new AppsScriptAuthenticationConfig({ enabled: provider }),
    });
    expect(provider).not.toHaveBeenCalled();
    expect(registration.methods.emailPassword).toBe(false);
    expect(registration.methods.appsScript).toBe(false);
    enabled = true;
    expect(registration.methods.emailPassword).toBe(true);
    expect(registration.methods.appsScript).toBe(true);
    expect(
      registration.email({
        name: "Taro",
        email: "user@example.com",
        password: "password123",
      }),
    ).toBeInstanceOf(UserDTO);
    enabled = false;
    expect(() =>
      registration.appsScript({
        name: "Staff",
        email: "staff@example.com",
      }),
    ).toThrow("Apps Script authentication is disabled");
    expect(repository.user.create).toHaveBeenCalledTimes(1);
  });

  describe("email()", () => {
    const input = {
      name: "Taro",
      email: "user@example.com",
      password: "password123",
    };

    it("UserとEmailPasswordAccountを作成し、Userを返す", () => {
      const repository = createRepository();
      const registration = createRegistration({ repository });

      const user = registration.email(input);

      expect(user).toBeInstanceOf(UserDTO);
      expect(user.name).toBe("Taro");
      expect(user).not.toHaveProperty("accounts");
      const storedUser = repository.user.create.mock.calls[0][0];
      expect(storedUser.accounts).toHaveLength(1);

      const account = storedUser.accounts[0];

      expect(account.userId).toBe(user.id);
      expect(account.identity).toBeInstanceOf(EmailPasswordIdentity);
      expect(account.identity.accountId).toBe(input.email);

      expect(repository.account.findByIdentity).toHaveBeenCalledWith(
        authPattern.emailPassword,
        input.email,
      );

      expect(repository.user.create).toHaveBeenCalledWith(
        expect.objectContaining({ id: user.id, name: user.name }),
      );
    });

    it("isSignupEnabled=falseでも登録できる", () => {
      const registration = createRegistration({
        emailPassword: new EmailPasswordAuthConfig({
          enabled: true,
          isSignupEnabled: false,
          pepper: "pepper",
        }),
      });

      expect(registration.email(input)).toBeInstanceOf(UserDTO);
    });

    it("認証方式がdisabledの場合は登録を拒否する", () => {
      const repository = createRepository();

      const registration = createRegistration({
        repository,
        emailPassword: new EmailPasswordAuthConfig({
          enabled: false,
          pepper: "pepper",
        }),
      });

      expect(() => registration.email(input)).toThrow(
        "Email and password authentication is disabled",
      );

      expect(repository.user.create).not.toHaveBeenCalled();
    });

    it("認証方式が未設定の場合は登録を拒否する", () => {
      const repository = createRepository();

      const registration = new AppsScriptAuthRegistration({
        repository,
        emailPassword: undefined,
        appsScript: new AppsScriptAuthenticationConfig({
          enabled: true,
        }),
        utilities: new NodeUtilities(),
      });

      expect(() => registration.email(input)).toThrow();

      expect(repository.user.create).not.toHaveBeenCalled();
    });

    it("既存Accountがある場合は登録を拒否する", () => {
      const repository = createRepository();

      vi.mocked(repository.account.findByIdentity).mockReturnValue({
        id: "existing-account",
        userId: "existing-user",
        identity: {
          providerName: authPattern.emailPassword,
          accountId: input.email,
        } as EmailPasswordIdentity,
      });

      const registration = createRegistration({ repository });

      expect(() => registration.email(input)).toThrow("Registration failed");

      expect(repository.user.create).not.toHaveBeenCalled();
    });

    it("Repositoryの保存エラーを伝播する", () => {
      const repository = createRepository();

      repository.user.create.mockImplementation(() => {
        throw new Error("Repository failure");
      });

      const registration = createRegistration({ repository });

      expect(() => registration.email(input)).toThrow("Repository failure");
    });
  });

  describe("appsScript()", () => {
    it("指定されたメールからUserとAccountを作成する", () => {
      const repository = createRepository();

      const registration = createRegistration({
        repository,
      });

      const user = registration.appsScript({
        name: "Staff",
        email: "staff@example.com",
      });

      expect(user).toBeInstanceOf(UserDTO);
      expect(user.name).toBe("Staff");
      expect(user).not.toHaveProperty("accounts");
      const storedUser = repository.user.create.mock.calls[0][0];
      expect(storedUser.accounts).toHaveLength(1);

      const account = storedUser.accounts[0];

      expect(account.userId).toBe(user.id);
      expect(account.identity).toBeInstanceOf(AppsScriptIdentity);
      expect(account.identity.accountId).toBe("staff@example.com");

      expect(repository.account.findByIdentity).toHaveBeenCalledWith(
        authPattern.appsScript,
        "staff@example.com",
      );

      expect(repository.user.create).toHaveBeenCalledWith(
        expect.objectContaining({ id: user.id, name: user.name }),
      );
    });

    it("isSignupEnabled=falseでも登録できる", () => {
      const registration = createRegistration({
        appsScript: new AppsScriptAuthenticationConfig({
          enabled: true,
          isSignupEnabled: false,
        }),
      });

      expect(
        registration.appsScript({ name: "Staff", email: "staff@example.com" }),
      ).toBeInstanceOf(UserDTO);
    });

    it("認証方式がdisabledの場合は登録を拒否する", () => {
      const repository = createRepository();

      const registration = createRegistration({
        repository,
        appsScript: new AppsScriptAuthenticationConfig({
          enabled: false,
        }),
      });

      expect(() =>
        registration.appsScript({ name: "Staff", email: "staff@example.com" }),
      ).toThrow("Apps Script authentication is disabled");

      expect(repository.user.create).not.toHaveBeenCalled();
    });

    it("認証方式が未設定の場合は登録を拒否する", () => {
      const repository = createRepository();

      const registration = new AppsScriptAuthRegistration({
        repository,
        emailPassword: new EmailPasswordAuthConfig({
          enabled: true,
          pepper: "pepper",
        }),
        appsScript: undefined,
        utilities: new NodeUtilities(),
      });

      expect(() =>
        registration.appsScript({ name: "Staff", email: "staff@example.com" }),
      ).toThrow();

      expect(repository.user.create).not.toHaveBeenCalled();
    });

    it("指定メールが空なら登録を拒否する", () => {
      const repository = createRepository();

      const registration = createRegistration({
        repository,
      });

      expect(() =>
        registration.appsScript({ name: "Staff", email: "" }),
      ).toThrow("Email is required");

      expect(repository.user.create).not.toHaveBeenCalled();
    });

    it("既存Accountがある場合は登録を拒否する", () => {
      const repository = createRepository();

      vi.mocked(repository.account.findByIdentity).mockReturnValue({
        id: "existing-account",
        userId: "existing-user",
        identity: {
          providerName: authPattern.appsScript,
          accountId: "staff@example.com",
        } as AppsScriptIdentity,
      });

      const registration = createRegistration({
        repository,
      });

      expect(() =>
        registration.appsScript({ name: "Staff", email: "staff@example.com" }),
      ).toThrow("Registration failed");

      expect(repository.user.create).not.toHaveBeenCalled();
    });
  });
});
