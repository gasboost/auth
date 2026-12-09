import { describe, expect, expectTypeOf, it, vi } from "vitest";

import {
  AppsScriptAuthorization,
  type AuthorizationRepository,
} from "../../src";
import { AuthorizationPolicy } from "../../src/authorization";

const policy = new AuthorizationPolicy({
  project: ["read", "update", "delete"],
} as const).linkRole("manager", {
  project: ["read", "update"],
});

function createRepository(): AuthorizationRepository {
  return {
    role: {
      findByUserId: vi.fn().mockReturnValue(["manager", "unknown"]),
      assign: vi.fn().mockReturnValue(undefined),
      revoke: vi.fn().mockReturnValue(undefined),
    },
    permission: {
      findByUserId: vi.fn().mockReturnValue([
        {
          permission: "project:update",
          effect: "deny",
        },
        {
          permission: "project:delete",
          effect: "allow",
        },
      ]),
      set: vi.fn().mockReturnValue(undefined),
      revoke: vi.fn().mockReturnValue(undefined),
    },
  };
}

describe("AppsScriptAuthorization", () => {
  it("repository-backedなresolve/canを提供する", () => {
    const repository = createRepository();
    const authorization = new AppsScriptAuthorization({
      policy,
      repository,
    });

    expect(authorization.resolve("user-1")).toEqual([
      "project:delete",
      "project:read",
    ]);
    expect(
      authorization.can("user-1", {
        project: ["delete"],
      }),
    ).toBe(true);
    expect(
      authorization.can("user-1", {
        project: ["update"],
      }),
    ).toBe(false);
  });

  it("assignment APIをrepositoryへ委譲する", () => {
    const repository = createRepository();
    const authorization = new AppsScriptAuthorization({
      policy,
      repository,
    });

    authorization.role.assign("user-1", "manager");
    authorization.role.revoke("user-1", "manager");
    authorization.permission.allow("user-1", "project:delete");
    authorization.permission.deny("user-1", "project:update");
    authorization.permission.revoke("user-1", "project:update");

    expect(repository.role.assign).toHaveBeenCalledWith("user-1", "manager");
    expect(repository.role.revoke).toHaveBeenCalledWith("user-1", "manager");
    expect(repository.permission.set).toHaveBeenCalledWith(
      "user-1",
      "project:delete",
      "allow",
    );
    expect(repository.permission.set).toHaveBeenCalledWith(
      "user-1",
      "project:update",
      "deny",
    );
    expect(repository.permission.revoke).toHaveBeenCalledWith(
      "user-1",
      "project:update",
    );
  });

  it("assignment APIのrole/permissionをpolicyの型に制約する", () => {
    const authorization = new AppsScriptAuthorization({
      policy,
      repository: createRepository(),
    });

    expectTypeOf(authorization.role.assign)
      .parameter(1)
      .toEqualTypeOf<"manager">();
    expectTypeOf(authorization.permission.allow)
      .parameter(1)
      .toEqualTypeOf<"project:read" | "project:update" | "project:delete">();
  });
});
