import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it } from "vitest";

import { Password } from "../../src/domain/Password";
import { EmailPasswordIdentity } from "../../src/identity/EmailPasswordIdentity";

describe("EmailPasswordIdentity", () => {
  it("Account.idをsaltとしてpasswordを検証できる", () => {
    const utilities = new NodeUtilities();

    const password = new Password("password", utilities, "pepper");

    const hashed = password.hash();

    const identity = new EmailPasswordIdentity({
      accountId: "user@example.com",
      password: hashed,
    });

    expect(identity.verify(password)).toBe(true);
  });
});
