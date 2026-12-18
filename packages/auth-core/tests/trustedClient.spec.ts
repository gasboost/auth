import { NodeUtilities } from "@gasboost/fake-node";
import { expect, it, vi } from "vitest";
import { AuthorizationPolicy } from "../src/authorization";
import { TrustedClientVerifier } from "../src";

const token = "0123456789abcdef0123456789abcdef";
const tokenHash =
  "3eb1bd439947eb762998e566ccc2e099c791118b2f40579cc4f7da2b5061b7f9";
const id = "workflow";

it("snapshots configured hashes and compares the entire SHA-256 digest", () => {
  const client = { id, tokenHash };
  const verifier = new TrustedClientVerifier(
    [client, { id: "other", tokenHash: tokenHash.slice(0, -1) + "0" }],
    new NodeUtilities(),
  );
  client.tokenHash = "";
  expect(verifier.verify(id, token)).toBe(true);
  expect(verifier.verify("other", token)).toBe(false);
  expect(verifier.verify(id, token + "a")).toBe(false);
  expect(verifier.verify(id, tokenHash)).toBe(false);
});

it("rejects unknown clients and malformed credentials before hashing", () => {
  const utilities = new NodeUtilities();
  const digest = vi.spyOn(utilities, "computeDigest");
  const verifier = new TrustedClientVerifier([{ id, tokenHash }], utilities);
  for (const invalid of ["missing", "", null, [], 42, "a".repeat(129)]) {
    expect(verifier.verify(invalid, token)).toBe(false);
  }
  for (const invalid of [
    undefined,
    {},
    [token],
    123,
    " ".repeat(32),
    "a".repeat(31),
    "b".repeat(513),
  ]) {
    expect(verifier.verify(id, invalid)).toBe(false);
  }
  expect(digest).not.toHaveBeenCalled();
});

it("rejects invalid or ambiguous configuration", () => {
  for (const clients of [
    [{ id: " ", tokenHash }],
    [{ id, tokenHash: token }],
    [
      { id, tokenHash },
      { id, tokenHash },
    ],
  ]) {
    expect(
      () => new TrustedClientVerifier(clients, new NodeUtilities()),
    ).toThrow("Invalid trusted client configuration");
  }
});

it("does not expose credentials from digest errors", () => {
  const utilities = new NodeUtilities();
  vi.spyOn(utilities, "computeDigest").mockImplementation(() => {
    throw new Error(token);
  });
  expect(
    new TrustedClientVerifier([{ id, tokenHash }], utilities).verify(id, token),
  ).toBe(false);
});

const policy = new AuthorizationPolicy({
  inventory: ["read", "reserve", "delete"],
  orders: ["read"],
}).linkRole("manager", { inventory: ["delete"] });

it("copies static grants, filters by policy and requires every action", () => {
  const permissions = [
    "inventory:read",
    "inventory:reserve",
    "orders:read",
    "inventory:unknown",
    "manager",
    "inventory:*",
  ];
  const verifier = new TrustedClientVerifier(
    [{ id, tokenHash, permissions }],
    new NodeUtilities(),
  );
  permissions.splice(0, permissions.length, "inventory:delete");
  expect(verifier.verify(id, token)).toBe(true);
  expect(verifier.resolve(id, policy)).toEqual([
    "inventory:read",
    "inventory:reserve",
    "orders:read",
  ]);
  expect(verifier.can(id, policy, { inventory: ["read"] })).toBe(true);
  expect(
    verifier.can(id, policy, {
      inventory: ["read", "reserve"],
      orders: ["read"],
    }),
  ).toBe(true);
  expect(verifier.can(id, policy, { inventory: ["read", "delete"] })).toBe(
    false,
  );
  // @ts-expect-error Runtime callers cannot request unrecognized actions.
  expect(verifier.can(id, policy, { inventory: ["unknown"] })).toBe(false);
  // @ts-expect-error Runtime callers cannot request unrecognized resources.
  expect(verifier.can(id, policy, { missing: ["read"] })).toBe(false);
});

it("distinguishes an unregistered client from a client with no grants", () => {
  const verifier = new TrustedClientVerifier(
    [{ id, tokenHash }],
    new NodeUtilities(),
  );
  expect(verifier.verify(id, token)).toBe(true);
  expect(verifier.resolve(id, policy)).toEqual([]);
  expect(verifier.can(id, policy, {})).toBe(true);
  expect(verifier.can(id, policy, { inventory: [] })).toBe(true);
  expect(verifier.can(id, policy, { inventory: ["read"] })).toBe(false);
  expect(verifier.resolve("missing", policy)).toBeNull();
  expect(verifier.can("missing", policy, {})).toBe(false);
  expect(verifier.can("missing", policy, { inventory: ["read"] })).toBe(false);
});

it("rejects malformed permission settings without disclosing their contents", () => {
  for (const permissions of [
    null,
    {},
    token,
    [null],
    [1],
    [""],
    ["  "],
    [token, {}],
    Array(1),
  ]) {
    expect(
      () =>
        new TrustedClientVerifier(
          [{ id, tokenHash, permissions: permissions as string[] }],
          new NodeUtilities(),
        ),
    ).toThrow(/^Invalid trusted client configuration$/);
  }
});

it("does not treat malformed requirements as empty grants", () => {
  const verifier = new TrustedClientVerifier(
    [{ id, tokenHash }],
    new NodeUtilities(),
  );
  for (const invalid of [
    null,
    [],
    "",
    new Date(),
    { inventory: "" },
    { inventory: null },
  ]) {
    expect(verifier.can(id, policy, invalid as never)).toBe(false);
  }
});
