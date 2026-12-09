import { AppsScriptAuthPat, createAuthTables, User } from "@gasboost/auth";
import { NodeUtilities } from "@gasboost/fake-node";
import { SheetDB, SheetTable } from "@gasboost/sheetorm";
import { afterEach, expect, it, vi } from "vitest";

import { SheetOrmAuthRepository } from "../src";
import { TestGateway } from "./TestGateway";
import { createRuntime } from "./runtime";

afterEach(() => vi.useRealTimers());

it("keeps the existing table definitions when PAT storage is disabled", () => {
  const definitions = createAuthTables();
  expect(definitions.pat).toBeUndefined();
  expect(definitions.schema.pat).toBeUndefined();
});

it("persists PATs in a configurable table and revokes without replacing the first timestamp", () => {
  vi.useFakeTimers();
  const time = Date.UTC(2026, 0, 1);
  vi.setSystemTime(time);
  const definitions = createAuthTables({
    pat: {
      modelName: "accessTokens",
      fields: { tokenHash: "digest", permissions: "scope" },
    },
  });
  const table = new SheetTable({ ...definitions.pat, dbId: "auth-db" });
  const db = new SheetDB({
    tables: [
      new SheetTable({ ...definitions.user, dbId: "auth-db" }),
      new SheetTable({ ...definitions.account, dbId: "auth-db" }),
      new SheetTable({ ...definitions.passwordReset, dbId: "auth-db" }),
      table,
    ] as const,
    gateway: new TestGateway(),
    ...createRuntime(),
  });
  db.migrate();
  const repository = new SheetOrmAuthRepository({
    db,
    schema: definitions.schema,
  });
  const patRepository = repository.pat!;
  const auth = new AppsScriptAuthPat(
    patRepository,
    repository.user,
    new NodeUtilities(),
  );
  const user = new User({ id: "user-1", name: "Taro", accounts: [] });
  repository.user.create(user);
  const first = auth.create(user.id, {
    name: "API",
    expiresAt: null,
    permissions: null,
  });
  const second = auth.create(user.id, {
    name: "API",
    expiresAt: new Date(time + 5000),
    permissions: [],
  });
  const third = auth.create(user.id, {
    name: "API",
    expiresAt: null,
    permissions: ["project:read"],
  });
  const rows = db.table("accessTokens").find();
  expect(rows.map((row) => row.scope)).toEqual([
    null,
    "[]",
    '["project:read"]',
  ]);
  expect(rows[0]?.digest).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(rows)).not.toContain(first.token);
  expect(patRepository.findByTokenHash(rows[0]!.digest)?.id).toBe(first.pat.id);
  expect(auth.verify(second.token)?.expiresAt).toEqual(second.pat.expiresAt);
  expect(auth.verify(third.token)?.permissions).toEqual(["project:read"]);
  expect(auth.list(user.id)).toEqual([first.pat, second.pat, third.pat]);
  expect(auth.list("unknown")).toEqual([]);

  vi.setSystemTime(time + 1000);
  auth.revoke(first.pat.id);
  vi.setSystemTime(time + 2000);
  auth.revoke(first.pat.id);
  auth.revoke("unknown");

  expect(auth.verify(first.token)).toBeNull();
  expect(auth.list(user.id)[0]?.revokedAt).toEqual(new Date(time + 1000));
  expect(db.table("accessTokens").find()).toHaveLength(3);
});
