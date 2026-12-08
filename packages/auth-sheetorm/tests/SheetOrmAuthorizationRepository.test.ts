import { createAuthorizationTables } from "@gasboost/auth";
import { SheetDB, SheetTable } from "@gasboost/sheetorm";
import { describe, expect, it } from "vitest";

import { SheetOrmAuthorizationRepository } from "../src";
import { TestGateway } from "./TestGateway";
import { createRuntime } from "./runtime";

function createRepository() {
  const definitions = createAuthorizationTables();
  const tables = [
    new SheetTable({ ...definitions.role, dbId: "auth-db" }),
    new SheetTable({ ...definitions.permission, dbId: "auth-db" }),
  ] as const;

  const gateway = new TestGateway();

  const db = new SheetDB({
    tables,
    gateway,
    ...createRuntime(),
  });

  const repository = new SheetOrmAuthorizationRepository({
    db,
    schema: definitions.schema,
  });

  return {
    db,
    repository,
  };
}

describe("SheetOrmAuthorizationRepository", () => {
  it("role assignmentを保存・取得・削除できる", () => {
    const { db, repository } = createRepository();

    repository.role.assign("user-1", "manager");
    repository.role.assign("user-1", "member");
    repository.role.assign("user-2", "admin");

    expect(db.table("authorizationRole").find()).toEqual([
      {
        id: "user-1:manager",
        userId: "user-1",
        role: "manager",
      },
      {
        id: "user-1:member",
        userId: "user-1",
        role: "member",
      },
      {
        id: "user-2:admin",
        userId: "user-2",
        role: "admin",
      },
    ]);
    expect(repository.role.findByUserId("user-1")).toEqual([
      "manager",
      "member",
    ]);

    repository.role.revoke("user-1", "manager");

    expect(repository.role.findByUserId("user-1")).toEqual(["member"]);
  });

  it("permission overrideを保存・取得・削除できる", () => {
    const { db, repository } = createRepository();

    repository.permission.set("user-1", "project:update", "deny");
    repository.permission.set("user-1", "project:delete", "allow");
    repository.permission.set("user-2", "project:read", "allow");

    expect(db.table("authorizationPermission").find()).toEqual([
      {
        id: "user-1:project%3Aupdate",
        userId: "user-1",
        permission: "project:update",
        effect: "deny",
      },
      {
        id: "user-1:project%3Adelete",
        userId: "user-1",
        permission: "project:delete",
        effect: "allow",
      },
      {
        id: "user-2:project%3Aread",
        userId: "user-2",
        permission: "project:read",
        effect: "allow",
      },
    ]);
    expect(repository.permission.findByUserId("user-1")).toEqual([
      {
        permission: "project:update",
        effect: "deny",
      },
      {
        permission: "project:delete",
        effect: "allow",
      },
    ]);

    repository.permission.revoke("user-1", "project:update");

    expect(repository.permission.findByUserId("user-1")).toEqual([
      {
        permission: "project:delete",
        effect: "allow",
      },
    ]);
  });
});
