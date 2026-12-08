import {
  InMemoryContext,
  InMemorySession,
  OAuthScope,
  SecurityPolicy,
} from "@gasboost/fake-core";
import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it, vi } from "vitest";

import { AppsScriptAuthSignIn } from "../../src/api/AppsScriptAuthSignIn";
import { AppsScriptAuthenticationConfig } from "../../src/authentication/AppsScriptAuthentication";
import { EmailPasswordAuthConfig } from "../../src/authentication/EmailPasswordAuthentication";
import { Account } from "../../src/domain/Account";
import { Password } from "../../src/domain/Password";
import { User } from "../../src/domain/User";
import { AppsScriptIdentity } from "../../src/identity/AppsScriptIdentity";
import { EmailPasswordIdentity } from "../../src/identity/EmailPasswordIdentity";
import type { AppsScriptAuthRepository } from "../../src/storage/AppsScriptAuthRepository";
import type { AppsScriptSessionStorage } from "../../src/storage/AppsScriptSessionStorage";

function createSession(email: string) {
  const context = new InMemoryContext(
    "owner@example.com",
    email,
    {
      type: "WEB_APP",
      executeAs: "USER",
    },
    new SecurityPolicy([OAuthScope.USERINFO_EMAIL]),
    "ja",
    "Asia/Tokyo",
  );

  return new InMemorySession(context);
}

function createSessionStorage() {
  return {
    save: vi.fn(),
    get: vi.fn(),
    delete: vi.fn(),
    cleanupExpired: vi.fn(),
  } satisfies AppsScriptSessionStorage;
}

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

describe("AppsScriptAuthSignIn", () => {
  it("emailPasswordが有効な場合はemailでsign inできる", () => {
    const utilities = new NodeUtilities();
    const pepper = "pepper";

    const accountId = "account-1";

    const hashedPassword = new Password("password", utilities, pepper).hash();

    const account = new Account({
      id: accountId,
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

    const sessionStorage = createSessionStorage();

    const signIn = new AppsScriptAuthSignIn({
      sessionStorage,
      repository,
      emailPassword: new EmailPasswordAuthConfig({
        enabled: true,
        pepper,
        isSignupEnabled: true,
      }),
      appsScript: new AppsScriptAuthenticationConfig({
        enabled: false,
      }),
      utilities,
      session: createSession(""),
      expiresIn: 1000,
    });

    const result = signIn.email({
      email: "user@example.com",
      password: "password",
    });

    expect(result.user).toEqual({ id: user.id, name: user.name });
    expect(result.user).not.toHaveProperty("accounts");
    expect(result.session.userId).toBe("user-1");
    expect(sessionStorage.save).toHaveBeenCalledWith(result.session);
  });

  it("emailPasswordが無効な場合はemail sign inを拒否する", () => {
    const signIn = new AppsScriptAuthSignIn({
      sessionStorage: createSessionStorage(),
      repository: createRepository(),
      emailPassword: new EmailPasswordAuthConfig({
        enabled: false,
        pepper: "pepper",
        isSignupEnabled: false,
      }),
      appsScript: new AppsScriptAuthenticationConfig({
        enabled: false,
      }),
      utilities: new NodeUtilities(),
      session: createSession(""),
      expiresIn: 1000,
    });

    expect(() =>
      signIn.email({
        email: "user@example.com",
        password: "password",
      }),
    ).toThrow("Email and password authentication is disabled");
  });

  it("appsScriptが有効な場合はActiveUserでsign inできる", () => {
    const account = new Account({
      id: "account-1",
      userId: "user-1",
      identity: new AppsScriptIdentity({
        googleAccountAddress: "user@example.com",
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

    const sessionStorage = createSessionStorage();

    const signIn = new AppsScriptAuthSignIn({
      sessionStorage,
      repository,
      emailPassword: new EmailPasswordAuthConfig({
        enabled: false,
        pepper: "pepper",
        isSignupEnabled: false,
      }),
      appsScript: new AppsScriptAuthenticationConfig({
        enabled: true,
      }),
      utilities: new NodeUtilities(),
      session: createSession("user@example.com"),
      expiresIn: 1000,
    });

    const result = signIn.appsScript({});

    expect(result.user).toEqual({ id: user.id, name: user.name });
    expect(result.user).not.toHaveProperty("accounts");
    expect(result.session.userId).toBe("user-1");
    expect(sessionStorage.save).toHaveBeenCalledWith(result.session);
  });

  it("appsScriptが無効な場合はApps Script sign inを拒否する", () => {
    const signIn = new AppsScriptAuthSignIn({
      sessionStorage: createSessionStorage(),
      repository: createRepository(),
      emailPassword: new EmailPasswordAuthConfig({
        enabled: false,
        pepper: "pepper",
        isSignupEnabled: false,
      }),
      appsScript: new AppsScriptAuthenticationConfig({
        enabled: false,
      }),
      utilities: new NodeUtilities(),
      session: createSession("user@example.com"),
      expiresIn: 1000,
    });

    expect(() => signIn.appsScript({})).toThrow(
      "Apps Script authentication is disabled",
    );
  });
});
