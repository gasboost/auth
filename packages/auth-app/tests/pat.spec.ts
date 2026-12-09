import { AppsScript, type InferAppsScript } from "@gasboost/app";
import {
  AppsScriptAuth,
  AppsScriptAuthorization,
  User,
  type StoredPat,
} from "@gasboost/auth";
import { AuthorizationPolicy } from "@gasboost/auth/authorization";
import { AUTH_METADATA_KEY } from "@gasboost/auth-client/metadata";
import { expect, expectTypeOf, it, vi } from "vitest";

import { publicApiFixture } from "../../auth-core/tests/helpers/publicApi";
import {
  authErrorHandler,
  authentication,
  authorization,
  patAuthentication,
  patHandlers,
} from "../src";

function setup() {
  const { config } = publicApiFixture();
  const rows = new Map<string, StoredPat>();
  const auth = new AppsScriptAuth({
    ...config,
    pat: { enabled: true },
    repository: {
      ...config.repository,
      pat: {
        create: (pat) => {
          rows.set(pat.id, pat);
        },
        listByUserId: (id) =>
          [...rows.values()].filter((pat) => pat.userId === id),
        findByTokenHash: (hash) =>
          [...rows.values()].find((pat) => pat.tokenHash === hash) ?? null,
        revoke: (id, revokedAt) => {
          const pat = rows.get(id);
          if (pat?.revokedAt === null) rows.set(id, { ...pat, revokedAt });
        },
      },
    },
  });
  const { user, session } = auth.signUp.appsScript({ name: "Taro" });
  const metadata = { [AUTH_METADATA_KEY]: { token: session.id } };
  const input = { name: "API", expiresAt: null, permissions: null };
  const output = {} as GoogleAppsScript.Content.TextOutput;
  return { auth, user, session, metadata, config, input, output };
}

function postEvent(
  parameters: Record<string, string[]>,
  queryString = "",
  body = "",
): GoogleAppsScript.Events.DoPost {
  return {
    queryString,
    pathInfo: "",
    contextPath: "",
    contentLength: body.length,
    parameter: Object.fromEntries(
      Object.entries(parameters).map(([key, values]) => [key, values[0] ?? ""]),
    ),
    parameters,
    postData: {
      length: body.length,
      name: "postData",
      type: "application/x-www-form-urlencoded",
      contents: body,
    },
  };
}

it("authenticates GET and POST with a single PAT parameter and sets typed PAT state", () => {
  const { auth, user, input, output } = setup();
  const { token, pat } = auth.pat.create(user.id, {
    ...input,
    permissions: ["project:read"],
  });
  const app = new AppsScript()
    .get(
      (_request, context) => {
        expect(context.state.get("pat")).toEqual(pat);
        expect(context.state.get("principal")).toEqual({
          userId: user.id,
          permissions: ["project:read"],
        });
        // @ts-expect-error PAT authentication does not produce a session.
        expect(context.state.get("session")).toBeUndefined();
        return output;
      },
      [patAuthentication(auth)],
    )
    .post(
      (_request, context) => {
        expect(context.state.get("pat")).toEqual(pat);
        return output;
      },
      [patAuthentication(auth)],
    );
  const queryEvent = postEvent(
    { path: ["mcp"], pat: [token] },
    `path=mcp&pat=${token}`,
  );
  const formEvent = postEvent({ pat: [token] }, "", `pat=${token}`);
  expect(app.callGet(queryEvent)).toBe(output);
  expect(app.callPost(queryEvent)).toBe(output);
  expect(app.callPost(formEvent)).toBe(output);
});

it("rejects missing, duplicate, invalid and legacy PAT parameters and any RPC invocation", async () => {
  const { auth, user, input, output, metadata } = setup();
  const { token } = auth.pat.create(user.id, input);
  const verify = vi.spyOn(auth.pat, "verify");
  const handler = vi.fn(() => output);
  const app = new AppsScript()
    .use(authErrorHandler())
    .get(handler, [patAuthentication(auth)])
    .post(handler, [patAuthentication(auth)])
    .call("patOnlyRpc", () => true, [patAuthentication(auth)]);

  const rejectedEvents = [
    postEvent({}),
    postEvent({ pat: [] }),
    postEvent({ pat: [""] }, "pat="),
    postEvent({ pat: ["bad"] }, "pat=bad"),
    postEvent({ "pat-token": [token] }, `pat-token=${token}`),
    postEvent({ pat: [token, token] }, `pat=${token}&pat=${token}`),
    postEvent({ pat: [token, token] }, `pat=${token}`, `pat=${token}`),
  ];
  for (const event of rejectedEvents) {
    expect(() => app.callGet(event)).toThrow(
      expect.objectContaining({ code: "UNAUTHORIZED" }),
    );
    expect(() => app.callPost(event)).toThrow(
      expect.objectContaining({ code: "UNAUTHORIZED" }),
    );
  }
  expect(verify.mock.calls).toEqual([["bad"], ["bad"]]);
  expect(handler).not.toHaveBeenCalled();
  await expect(
    app.dispatch("patOnlyRpc", { pat: token }, metadata),
  ).rejects.toThrow('"code":"UNAUTHORIZED"');
});

it("uses the same policy on Session and PAT paths and intersects with the current user permissions", async () => {
  const { auth, user, input, output, metadata } = setup();
  const policy = new AuthorizationPolicy({
    project: ["read", "update", "delete"],
  }).linkRole("member", { project: ["read", "update", "delete"] });
  let roles = ["member"];
  const service = new AppsScriptAuthorization({
    policy,
    repository: {
      role: {
        findByUserId: () => roles,
        assign: () => undefined,
        revoke: () => undefined,
      },
      permission: {
        findByUserId: () => [{ permission: "project:delete", effect: "deny" }],
        set: () => undefined,
        revoke: () => undefined,
      },
    },
  });
  const scoped = auth.pat.create(user.id, {
    ...input,
    permissions: ["project:read", "project:delete"],
  });
  const open = auth.pat.create(user.id, input);
  const empty = auth.pat.create(user.id, { ...input, permissions: [] });
  const read = authorization(service, { project: ["read"] });
  const readAndUpdate = authorization(service, { project: ["read", "update"] });
  const remove = authorization(service, { project: ["delete"] });
  const app = new AppsScript()
    .use(authErrorHandler())
    .get(() => output, [patAuthentication(auth), read])
    .post(() => output, [patAuthentication(auth), readAndUpdate])
    .call("sessionProtected", () => true, [
      authentication(auth),
      readAndUpdate,
    ]);
  const event = (token: string) => postEvent({ pat: [token] });
  const denied = expect.objectContaining({ code: "FORBIDDEN" });

  expect(app.callGet(event(scoped.token))).toBe(output);
  expect(() => app.callPost(event(scoped.token))).toThrow(denied);
  expect(app.callPost(event(open.token))).toBe(output);
  expect(() => app.callGet(event(empty.token))).toThrow(denied);
  expect(() =>
    new AppsScript()
      .get(() => output, [patAuthentication(auth), remove])
      .callGet(event(scoped.token)),
  ).toThrow(denied);
  expect(
    (await app.dispatch("sessionProtected", undefined, metadata)).contents,
  ).toBe("true");

  roles = [];
  expect(() => app.callGet(event(scoped.token))).toThrow(denied);
  await expect(
    app.dispatch("sessionProtected", undefined, metadata),
  ).rejects.toThrow('"code":"FORBIDDEN"');
});

it("fails closed when a legacy authorization service could ignore a PAT permission scope", () => {
  const { auth, input, output, user } = setup();
  const { token } = auth.pat.create(user.id, { ...input, permissions: [] });
  const can = vi.fn(() => true);
  const app = new AppsScript().get(
    () => output,
    [patAuthentication(auth), authorization({ can }, { project: ["read"] })],
  );
  expect(() => app.callGet(postEvent({ pat: [token] }))).toThrow(
    expect.objectContaining({ code: "FORBIDDEN" }),
  );
  expect(can).not.toHaveBeenCalled();
});

it("manages only the caller's tokens over session-authenticated RPC", async () => {
  const { auth, config, user, session, metadata, input, output } = setup();
  config.repository.user.create(
    new User({ id: "other", name: "Other", accounts: [] }),
  );
  const other = auth.pat.create("other", input);
  const handlers = patHandlers(auth);
  const app = new AppsScript()
    .use(authErrorHandler())
    .use(authentication(auth))
    .calls(handlers);
  type Rpc = InferAppsScript<typeof app>;
  expectTypeOf<Rpc["createPat"]["input"]["expiresAt"]>().toEqualTypeOf<
    string | null
  >();
  expectTypeOf<
    Rpc["createPat"]["result"]["pat"]["createdAt"]
  >().toEqualTypeOf<string>();

  const response = await app.dispatch(
    "createPat",
    { ...input, userId: "other" },
    metadata,
  );
  const created = JSON.parse(response.contents);
  expect(created.pat.userId).toBe(user.id);
  expect(auth.pat.verify(created.token)?.id).toBe(created.pat.id);

  const listed = await app.dispatch("listPats", undefined, metadata);
  expect(JSON.parse(listed.contents)).toEqual([created.pat]);
  expect(listed.contents).not.toContain(created.token);
  expect(listed.contents).not.toContain("tokenHash");

  await app.dispatch(
    "revokePat",
    { patId: other.pat.id, userId: "other" },
    metadata,
  );
  await app.dispatch("revokePat", { patId: "missing" }, metadata);
  expect(auth.pat.verify(other.token)).not.toBeNull();
  await app.dispatch("revokePat", { patId: created.pat.id }, metadata);
  expect(auth.pat.verify(created.token)).toBeNull();

  await expect(
    app.dispatch("createPat", input, {
      [AUTH_METADATA_KEY]: { token: other.token },
    }),
  ).rejects.toThrow('"code":"UNAUTHORIZED"');

  const http = new AppsScript().post(
    (_request, context) => {
      // @ts-expect-error PAT state cannot call the session-only management handlers.
      handlers.createPat(input, context);
      return output;
    },
    [patAuthentication(auth)],
  );
  expect(() => http.callPost(postEvent({ pat: [other.token] }))).toThrow(
    expect.objectContaining({ code: "UNAUTHORIZED" }),
  );

  auth.signOut.execute(session.id);
  expect(auth.pat.verify(other.token)).not.toBeNull();
  await expect(app.dispatch("listPats", undefined, metadata)).rejects.toThrow(
    '"code":"UNAUTHORIZED"',
  );
});

it("propagates backend failures without turning them into unauthorized responses", () => {
  const verify = vi.fn(() => {
    throw new Error("PAT repository operation failed");
  });
  const app = new AppsScript().post(() => {
    throw new Error("unexpected handler");
  }, [patAuthentication({ pat: { verify } })]);
  expect(() => app.callPost(postEvent({ pat: ["present"] }))).toThrow(
    /^PAT repository operation failed$/,
  );
});
