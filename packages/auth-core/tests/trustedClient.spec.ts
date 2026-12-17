import { NodeUtilities } from "@gasboost/fake-node";
import { expect, it, vi } from "vitest";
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
