import {
  Account,
  AppsScriptIdentity,
  EmailPasswordIdentity,
  HashedPassword,
  User,
  authPattern,
  createAuthTables,
} from "@gasboost/auth";
import { SheetDB, SheetTable } from "@gasboost/sheetorm";
import { describe, expect, it, vi } from "vitest";

import { SheetOrmAuthRepository } from "../src/SheetOrmAuthRepository";
import { TestGateway } from "./TestGateway";
import { createRuntime } from "./runtime";

function createRepository() {
  const definitions = createAuthTables();
  const tables = [
    new SheetTable({ ...definitions.user, dbId: "auth-db" }),
    new SheetTable({ ...definitions.account, dbId: "auth-db" }),
    new SheetTable({ ...definitions.passwordReset, dbId: "auth-db" }),
  ] as const;

  const gateway = new TestGateway();

  const db = new SheetDB({
    tables,
    gateway,
    ...createRuntime(),
  });

  const repository = new SheetOrmAuthRepository({
    db,
    schema: definitions.schema,
  });

  return {
    db,
    gateway,
    repository,
  };
}

function createUser() {
  const emailAccount = new Account({
    id: "account-email",
    userId: "user-1",
    identity: new EmailPasswordIdentity({
      accountId: "taro@example.com",
      password: new HashedPassword({
        value: "hashed-password",
      }),
    }),
  });

  const appsScriptAccount = new Account({
    id: "account-apps-script",
    userId: "user-1",
    identity: new AppsScriptIdentity({
      googleAccountAddress: "taro@example.com",
    }),
  });

  return new User({
    id: "user-1",
    name: "Taro",
    accounts: [emailAccount, appsScriptAccount],
  });
}

describe("SheetOrmAuthRepository", () => {
  describe("user.create", () => {
    it("UserとAccountを保存できる", () => {
      const { db, repository } = createRepository();

      const user = createUser();

      const result = repository.user.create(user);

      expect(result).toBe(user);

      const users = db.table("user").find();

      expect(users).toEqual([
        {
          id: "user-1",
          name: "Taro",
        },
      ]);

      const accounts = db.table("account").find();

      expect(accounts).toHaveLength(2);
    });

    it("emailPassword AccountではpasswordHashを保存する", () => {
      const { db, repository } = createRepository();

      repository.user.create(createUser());

      const accounts = db.table("account").find();

      expect(
        accounts.find(
          (account) => account.provider === authPattern.emailPassword,
        ),
      ).toEqual({
        id: "account-email",
        userId: "user-1",
        provider: authPattern.emailPassword,
        providerAccountId: "taro@example.com",
        passwordHash: "hashed-password",
      });
    });

    it("Apps Script AccountではpasswordHashをnullで保存する", () => {
      const { db, repository } = createRepository();

      repository.user.create(createUser());

      const accounts = db.table("account").find();

      expect(
        accounts.find((account) => account.provider === authPattern.appsScript),
      ).toEqual({
        id: "account-apps-script",
        userId: "user-1",
        provider: authPattern.appsScript,
        providerAccountId: "taro@example.com",
        passwordHash: null,
      });
    });
  });

  describe("user.find", () => {
    it("Userと複数Accountを復元できる", () => {
      const { repository } = createRepository();

      repository.user.create(createUser());

      const user = repository.user.find("user-1");

      expect(user).not.toBeNull();

      expect(user?.id).toBe("user-1");
      expect(user?.name).toBe("Taro");
      expect(user?.accounts).toHaveLength(2);

      const emailAccount = user?.account(authPattern.emailPassword);

      expect(emailAccount?.id).toBe("account-email");

      expect(emailAccount?.identity).toBeInstanceOf(EmailPasswordIdentity);

      const appsScriptAccount = user?.account(authPattern.appsScript);

      expect(appsScriptAccount?.id).toBe("account-apps-script");

      expect(appsScriptAccount?.identity).toBeInstanceOf(AppsScriptIdentity);
    });

    it("Userが存在しない場合はnullを返す", () => {
      const { repository } = createRepository();

      expect(repository.user.find("not-found")).toBeNull();
    });
  });

  describe("account.findByIdentity", () => {
    it("emailPassword Accountをidentityから取得できる", () => {
      const { repository } = createRepository();

      repository.user.create(createUser());

      const account = repository.account.findByIdentity(
        authPattern.emailPassword,
        "taro@example.com",
      );

      expect(account).not.toBeNull();
      expect(account?.id).toBe("account-email");
      expect(account?.userId).toBe("user-1");

      expect(account?.identity).toBeInstanceOf(EmailPasswordIdentity);

      const identity = account?.identity;

      if (!(identity instanceof EmailPasswordIdentity)) {
        throw new Error("Expected EmailPasswordIdentity");
      }

      expect(identity.accountId).toBe("taro@example.com");

      expect(identity.password.value).toBe("hashed-password");
    });

    it("Apps Script Accountをidentityから取得できる", () => {
      const { repository } = createRepository();

      repository.user.create(createUser());

      const account = repository.account.findByIdentity(
        authPattern.appsScript,
        "taro@example.com",
      );

      expect(account).not.toBeNull();

      expect(account?.id).toBe("account-apps-script");

      expect(account?.identity).toBeInstanceOf(AppsScriptIdentity);

      expect(account?.identity.accountId).toBe("taro@example.com");
    });

    it("identityが存在しない場合はnullを返す", () => {
      const { repository } = createRepository();

      expect(
        repository.account.findByIdentity(
          authPattern.emailPassword,
          "nobody@example.com",
        ),
      ).toBeNull();
    });

    it("UserとAccountを同一transaction内で保存する", () => {
      const { db, repository } = createRepository();

      const transactionSpy = vi.spyOn(db, "transaction");
      const createSpy = vi.spyOn(db, "create");

      repository.user.create(createUser());

      expect(transactionSpy).toHaveBeenCalledTimes(1);
      expect(createSpy).toHaveBeenCalledTimes(2);

      const transactionCallOrder = transactionSpy.mock.invocationCallOrder[0];

      const firstCreateCallOrder = createSpy.mock.invocationCallOrder[0];

      const secondCreateCallOrder = createSpy.mock.invocationCallOrder[1];

      expect(transactionCallOrder).toBeLessThan(firstCreateCallOrder);

      expect(transactionCallOrder).toBeLessThan(secondCreateCallOrder);
    });
  });
});

describe("account.create", () => {
  function gasAccount(
    userId = "user-1",
    email = "gas@example.com",
    id = "gas-new",
  ) {
    return new Account({
      id,
      userId,
      identity: new AppsScriptIdentity({ googleAccountAddress: email }),
    });
  }
  it("adds to an existing user and preserves its original name and credential", () => {
    const { repository, db } = createRepository();
    const original = createUser();
    original.accounts.splice(1);
    repository.user.create(original);
    const added = gasAccount();
    expect(repository.account.create(added)).toBe(added);
    const stored = repository.user.find(original.id);
    expect(stored?.name).toBe(original.name);
    expect(stored?.accounts).toHaveLength(2);
    expect(stored?.account(authPattern.emailPassword)).toEqual(
      original.accounts[0],
    );
    expect(db.table("user").find()).toHaveLength(1);
  });
  it("rejects missing users without writing", () => {
    const { repository, db } = createRepository();
    expect(() => repository.account.create(gasAccount())).toThrow(
      "User not found",
    );
    expect(db.table("account").find()).toEqual([]);
  });
  it("rejects identity and provider duplicates, including retry and another user", () => {
    const { repository, db } = createRepository();
    repository.user.create(createUser());
    repository.user.create(
      new User({ id: "other", name: "Other", accounts: [] }),
    );
    const before = db.table("account").find();
    expect(() =>
      repository.account.create(gasAccount("other", "taro@example.com")),
    ).toThrow("already registered");
    expect(() => repository.account.create(gasAccount())).toThrow(
      "already has an account",
    );
    expect(() =>
      repository.account.create(gasAccount("user-1", "taro@example.com")),
    ).toThrow("already registered");
    expect(db.table("account").find()).toEqual(before);
  });
  it("rejects account ID reuse even with a different provider and user", () => {
    const { repository, db } = createRepository();
    repository.user.create(createUser());
    repository.user.create(
      new User({ id: "other", name: "Other", accounts: [] }),
    );
    expect(() =>
      repository.account.create(
        gasAccount("other", "different@example.com", "account-email"),
      ),
    ).toThrow("Account ID");
    expect(db.table("account").find()).toHaveLength(2);
  });
  it("registration checks collisions in the transaction before creating a user", () => {
    const { repository, db } = createRepository();
    repository.user.create(createUser());
    expect(() =>
      repository.user.create(
        new User({
          id: "other",
          name: "Other",
          accounts: [gasAccount("other", "taro@example.com")],
        }),
      ),
    ).toThrow("already registered");
    expect(db.table("user").find()).toHaveLength(1);
    expect(db.table("account").find()).toHaveLength(2);
  });
  it("equal emails across providers remain separate users until explicit linking", () => {
    const { repository, db } = createRepository();
    const original = createUser();
    original.accounts.splice(1);
    repository.user.create(original);
    repository.user.create(
      new User({
        id: "other",
        name: "Other",
        accounts: [gasAccount("other", "taro@example.com")],
      }),
    );
    expect(db.table("user").find()).toHaveLength(2);
    expect(
      repository.account.findByIdentity(
        authPattern.emailPassword,
        "taro@example.com",
      )?.userId,
    ).toBe("user-1");
    expect(
      repository.account.findByIdentity(
        authPattern.appsScript,
        "taro@example.com",
      )?.userId,
    ).toBe("other");
  });
});
