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
  clientAuthorization,
  trustedUserAuthentication,
} from "../src";

const client = { id: "workflow", token: "0123456789abcdef0123456789abcdef" };
const auth = { userId: "alice" };
const output = {} as GoogleAppsScript.Content.TextOutput;
const denied = expect.objectContaining({
  code: "UNAUTHORIZED",
  message: "Unauthorized",
});

function post(metadata: unknown, input: unknown = { userId: "mallory" }) {
  return {
    postData: {
      contents: JSON.stringify({ input, metadata }),
    },
  } as GoogleAppsScript.Events.DoPost;
}

function setup(permissions?: readonly string[]) {
  const { config } = publicApiFixture();
  const find = vi.spyOn(config.repository.user, "find");
  const receiver = new AppsScriptAuth({
    ...config,
    trustedClients: [
      {
        id: client.id,
        permissions,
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
  return { app, handler, roles, find, receiver, service };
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

const policy = new AuthorizationPolicy({ expense: ["read", "create"] });
const forbidden = expect.objectContaining({
  code: "FORBIDDEN",
  message: "Forbidden",
});

it("runs service-only handlers without user metadata, principal or storage", () => {
  const { receiver, find, roles } = setup(["expense:read"]);
  const handler = vi.fn();
  const app = new AppsScript().post(
    (_request, context) => {
      handler(context.state.get("trustedClientId"));
      // @ts-expect-error Client authorization cannot supply a user principal.
      expect(context.state.get("principal")).toBeUndefined();
      return output;
    },
    [
      authErrorHandler(),
      clientAuthentication(receiver),
      clientAuthorization(receiver, policy, { expense: ["read"] }),
    ],
  );
  expect(app.callPost(post({ client }))).toBe(output);
  expect(handler).toHaveBeenCalledExactlyOnceWith(client.id);
  expect(roles).not.toHaveBeenCalled();
  expect(find).not.toHaveBeenCalled();
});

it("requires authentication before authorization, even for an empty requirement", () => {
  const { receiver, handler } = setup();
  const can = vi.spyOn(receiver.trustedClient, "can");
  const check = clientAuthorization(receiver, policy, {});
  // @ts-expect-error Client authorization requires ClientAuthState.
  const unguarded = new AppsScript().post(handler, [check]);
  expect(() => unguarded.callPost(post({ client }))).toThrow(denied);
  const app = new AppsScript().post(handler, [
    authErrorHandler(),
    clientAuthentication(receiver),
    check,
  ]);
  expect(() =>
    app.callPost(post({ client: { ...client, token: client.token + "x" } })),
  ).toThrow(denied);
  expect(can).not.toHaveBeenCalled();
  expect(handler).not.toHaveBeenCalled();
});

it("ignores client identity and grants supplied outside the verified client state", () => {
  const { receiver, handler } = setup();
  const can = vi.spyOn(receiver.trustedClient, "can");
  const app = new AppsScript().post(handler, [
    authErrorHandler(),
    clientAuthentication(receiver),
    clientAuthorization(receiver, policy, { expense: ["read"] }),
  ]);
  const forged = { trustedClientId: "admin", permissions: ["expense:read"] };
  const event = post({ client, ...forged }, forged);
  expect(() => app.callPost(event)).toThrow(forbidden);
  expect(can).toHaveBeenCalledExactlyOnceWith(client.id, policy, {
    expense: ["read"],
  });
  expect(handler).not.toHaveBeenCalled();
});

it("requires independent grants for client and user before delegating", () => {
  for (const allowedClient of [true, false]) {
    const { receiver, service, roles, find } = setup(
      allowedClient ? ["expense:read"] : ["expense:create"],
    );
    const handler = vi.fn(() => output);
    const app = new AppsScript().post(handler, [
      authErrorHandler(),
      clientAuthentication(receiver),
      clientAuthorization(receiver, policy, { expense: ["read"] }),
      trustedUserAuthentication(),
      authorization(service, { expense: ["read"] }),
    ]);
    const invoke = (userId: string) =>
      app.callPost(post({ client, auth: { userId } }));
    expect(() => invoke("bob")).toThrow(forbidden);
    expect(handler).not.toHaveBeenCalled();
    if (allowedClient) {
      expect(() => app.callPost(post({ client }))).toThrow(denied);
      expect(invoke("alice")).toBe(output);
      expect(handler).toHaveBeenCalledTimes(1);
      expect(roles.mock.calls).toEqual([["bob"], ["alice"]]);
    } else {
      expect(() => invoke("alice")).toThrow(forbidden);
      expect(handler).not.toHaveBeenCalled();
      expect(roles).not.toHaveBeenCalled();
    }
    expect(find).not.toHaveBeenCalled();
  }
});
