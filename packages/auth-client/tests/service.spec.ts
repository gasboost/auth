import { expect, it } from "vitest";
import {
  clientMetadataProvider,
  trustedUserMetadataProvider,
} from "../src/service";

it("reads the current principal on every call and returns isolated metadata", () => {
  const credentials = { id: "workflow", token: "example" };
  const client = clientMetadataProvider(credentials);
  let context = { principal: { userId: "alice" } };
  const user = trustedUserMetadataProvider(() => context.principal.userId);
  const first = { ...client(), ...user() };
  context = { principal: { userId: "bob" } };
  const second = { ...client(), ...user() };
  expect(first).toEqual({ client: credentials, auth: { userId: "alice" } });
  expect(second).toEqual({ client: credentials, auth: { userId: "bob" } });
  expect(first.client).not.toBe(second.client);
});
