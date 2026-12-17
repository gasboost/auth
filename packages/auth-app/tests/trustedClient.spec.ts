import { AppsScript } from "@gasboost/app";
import { AppsScriptAuth, AppsScriptAuthorization } from "@gasboost/auth";
import { AuthorizationPolicy } from "@gasboost/auth/authorization";
import {
  clientMetadataProvider,
  trustedUserMetadataProvider,
} from "@gasboost/auth-client/service";
import { expect, it, vi } from "vitest";
import { publicApiFixture } from "../../auth-core/tests/helpers/publicApi";
import {
  authErrorHandler,
  authorization,
  clientAuthentication,
  trustedUserAuthentication,
} from "../src";

const client = { id: "workflow", token: "0123456789abcdef0123456789abcdef" };
const auth = { userId: "alice" };
const output = {} as GoogleAppsScript.Content.TextOutput;
const denied = expect.objectContaining({
  code: "UNAUTHORIZED",
  message: "Unauthorized",
});

function post(metadata: unknown) {
  return {
    postData: {
      contents: JSON.stringify({ input: { userId: "mallory" }, metadata }),
    },
  } as GoogleAppsScript.Events.DoPost;
}

function setup() {
  const { config } = publicApiFixture();
  const find = vi.spyOn(config.repository.user, "find");
  const receiver = new AppsScriptAuth({
    ...config,
    trustedClients: [
      {
        id: client.id,
        tokenHash:
          "3eb1bd439947eb762998e566ccc2e099c791118b2f40579cc4f7da2b5061b7f9",
      },
    ],
  });
  const roles = vi.fn((id: string) => (id === "alice" ? ["member"] : []));
  const service = new AppsScriptAuthorization({
    policy: new AuthorizationPolicy({ expense: ["read"] }).linkRole("member", {
      expense: ["read"],
    }),
    repository: {
      role: {
        findByUserId: roles,
        assign: () => undefined,
        revoke: () => undefined,
      },
      permission: {
        findByUserId: () => [],
        set: () => undefined,
        revoke: () => undefined,
      },
    },
  });
  const handler = vi.fn();
  const app = new AppsScript().post(
    (_request, context) => {
      handler(
        context.state.get("trustedClientId"),
        context.state.get("principal"),
      );
      // @ts-expect-error Trusted clients do not create sessions.
      context.state.get("session");
      return output;
    },
    [
      authErrorHandler(),
      clientAuthentication(receiver),
      trustedUserAuthentication(),
      authorization(service, { expense: ["read"] }),
    ],
  );
  return { app, handler, roles, find, receiver };
}

it("uses the provider's principal for current authorization, never the input or a previous request", () => {
  const { app, handler, roles, find } = setup();
  let userId = "alice";
  const user = trustedUserMetadataProvider(() => userId);
  const credentials = clientMetadataProvider(client);
  const invoke = () => app.callPost(post({ ...credentials(), ...user() }));
  expect(invoke()).toBe(output);
  expect(handler).toHaveBeenCalledWith("workflow", {
    userId: "alice",
    permissions: null,
  });
  userId = "bob";
  expect(invoke).toThrow(expect.objectContaining({ code: "FORBIDDEN" }));
  expect(roles.mock.calls).toEqual([["alice"], ["bob"]]);
  expect(handler).toHaveBeenCalledTimes(1);
  expect(find).not.toHaveBeenCalled();
});

it("fails uniformly before authorization or DB access", () => {
  const { app, handler, roles, find, receiver } = setup();
  for (const metadata of [
    undefined,
    null,
    [],
    42,
    { auth },
    { client },
    { client: null, auth },
    { client: [client], auth },
    { client: { ...client, id: "unknown" }, auth },
    { client: { ...client, token: "x".repeat(32) }, auth },
    { client: { ...client, token: 42 }, auth },
    { client: { ...client, extra: true }, auth },
    { client, auth: { ...auth, token: "session" } },
    { client, auth: [auth] },
    ...[null, undefined, [], 42, {}, "", " ", "a\nb", "a".repeat(257)].map(
      (userId) => ({ client, auth: { userId } }),
    ),
  ])
    expect(() => app.callPost(post(metadata))).toThrow(denied);
  const invalid = post({});
  invalid.postData.contents = "{";
  expect(() => app.callPost(invalid)).toThrow(denied);
  expect(() =>
    new AppsScript()
      .get(() => output, [clientAuthentication(receiver)])
      .callGet(post({ client, auth })),
  ).toThrow(denied);
  expect(roles).not.toHaveBeenCalled();
  expect(find).not.toHaveBeenCalled();
  expect(handler).not.toHaveBeenCalled();
});

it("requires prior client authentication both statically and at runtime", () => {
  const app = new AppsScript().post(
    () => output,
    // @ts-expect-error The private verified claim is missing.
    [trustedUserAuthentication()],
  );
  expect(() => app.callPost(post({ client, auth }))).toThrow(denied);
});

it("rejects oversized and deeply nested bodies before parsing or verification", () => {
  const { app, receiver, roles } = setup();
  const verify = vi.spyOn(receiver.trustedClient, "verify");
  const event = post({ client, auth });
  const envelope = event.postData.contents;
  const parse = vi.spyOn(JSON, "parse");
  try {
    for (const body of [
      envelope.padEnd(65_537),
      JSON.stringify({
        input: "x".repeat(1_000_000),
        metadata: { client, auth },
      }),
      envelope.replace(
        '{"userId":"mallory"}',
        "[".repeat(32) + "0" + "]".repeat(32),
      ),
      envelope.replace(
        '{"userId":"mallory"}',
        '{"a":'.repeat(32) + "0" + "}".repeat(32),
      ),
    ]) {
      event.postData.contents = body;
      expect(() => app.callPost(event)).toThrow(denied);
    }
    expect(parse).not.toHaveBeenCalled();
  } finally {
    parse.mockRestore();
  }
  expect(verify).not.toHaveBeenCalled();
  expect(roles).not.toHaveBeenCalled();
});

it("accepts the exact size and depth limits and ignores quoted brackets", () => {
  const { app } = setup();
  const event = post({ client, auth });
  let input: unknown = '"\\[{'.repeat(50);
  for (let i = 0; i < 31; i++) input = [input];
  event.postData.contents = JSON.stringify({
    input,
    metadata: { client, auth },
  }).padEnd(65_536);
  expect(app.callPost(event)).toBe(output);
});
