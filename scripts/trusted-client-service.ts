// Compiled and executed in the packed consumer against the published service APIs.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import {
  AppsScript,
  AppsScriptRouter,
  type AppsScriptPostRequest,
} from "@gasboost/app";
import {
  AppsScriptRpcError,
  MicroServiceClient,
} from "@gasboost/client/service";
import { AuthorizationPolicy } from "@gasboost/auth/authorization";
import { TrustedClientVerifier } from "@gasboost/auth";
import {
  authentication,
  authErrorHandler,
  authorization,
  clientAuthentication,
  clientAuthorization,
  trustedUserAuthentication,
} from "@gasboost/auth-app";
import { AUTH_METADATA_KEY } from "@gasboost/auth-client/metadata";
import {
  clientMetadataProvider,
  trustedUserMetadataProvider,
} from "@gasboost/auth-client/service";
import { z } from "zod";

const token = randomBytes(32).toString("hex");
const id = "workflow";
const limitedToken = randomBytes(32).toString("hex");
const policy = new AuthorizationPolicy({
  expense: ["create"],
  service: ["identify"],
});
const trustedClient = new TrustedClientVerifier(
  [
    {
      id,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      permissions: ["expense:create", "service:identify"],
    },
    {
      id: "limited",
      tokenHash: createHash("sha256").update(limitedToken).digest("hex"),
    },
  ],
  {
    DigestAlgorithm: { SHA_256: "sha256" },
    computeDigest: (algorithm: string, value: string) =>
      Array.from(createHash(algorithm).update(value).digest()),
  } as unknown as GoogleAppsScript.Utilities.Utilities,
);
const service = { can: (userId: string) => userId !== "blocked" };
const router = new AppsScriptRouter<AppsScriptPostRequest>()
  .route(
    "createExpense",
    {
      input: z.object({ amount: z.number().int().positive() }),
      handle({ amount }, context) {
        return { amount, ownerId: context.state.get("principal").userId };
      },
    },
    [
      authErrorHandler(),
      clientAuthentication({ trustedClient }),
      clientAuthorization({ trustedClient }, policy, { expense: ["create"] }),
      trustedUserAuthentication(),
      authorization(service, { expense: ["create"] }),
    ],
  )
  .route(
    "identify",
    {
      input: z.object({}),
      handle(_, context) {
        return context.state.get("trustedClientId");
      },
    },
    [
      authErrorHandler(),
      clientAuthentication({ trustedClient }),
      clientAuthorization({ trustedClient }, policy, { service: ["identify"] }),
    ],
  );
type ExpenseRouter = typeof router;
const receiver = new AppsScript().post((request, context) =>
  router.dispatch(request.query("rpc"), request, context),
);

Object.assign(globalThis, {
  ContentService: {
    MimeType: { JSON: "application/json" },
    createTextOutput: (text: string) => ({ setMimeType: () => text }),
  },
  UrlFetchApp: {
    fetch(url: string, options: { payload: string }) {
      const rpc = new URL(url).searchParams.get("rpc");
      assert(rpc === "createExpense" || rpc === "identify");
      const body = receiver.callPost({
        queryString: "rpc=" + rpc,
        pathInfo: "",
        contextPath: "",
        contentLength: options.payload.length,
        parameter: { rpc },
        parameters: { rpc: [rpc] },
        postData: {
          name: "postData",
          type: "application/json",
          length: options.payload.length,
          contents: options.payload,
        },
      });
      return { getResponseCode: () => 200, getContentText: () => body };
    },
  },
});

const sessions = new Map([
  ["s1", "alice"],
  ["s2", "bob"],
  ["s3", "blocked"],
]);
function workflow(credential: string) {
  return new AppsScript()
    .use(
      authentication({
        session: {
          get(id) {
            const userId = sessions.get(id);
            return userId
              ? {
                  id,
                  userId,
                  createdAt: new Date(),
                  expiresAt: new Date(Date.now() + 60000),
                }
              : null;
          },
        },
      }),
    )
    .call("submit", (input: { amount: number; userId: string }, context) => {
      const expenses = new MicroServiceClient<ExpenseRouter>({
        url: "https://example.com/exec",
        queryPath: "rpc",
        metadataProviders: [
          clientMetadataProvider({ id, token: credential }),
          trustedUserMetadataProvider(
            () => context.state.get("principal").userId,
          ),
        ],
      });
      try {
        const result: { amount: number; ownerId: string } = expenses.call(
          "createExpense",
          { amount: input.amount },
        );
        return result;
      } catch (error) {
        if (!(error instanceof AppsScriptRpcError)) throw error;
        return { code: error.code, message: error.message };
      }
    });
}

async function submit(app: ReturnType<typeof workflow>, session: string) {
  const response = await app.dispatch(
    "submit",
    { amount: 5000, userId: "mallory" },
    {
      [AUTH_METADATA_KEY]: { token: session },
    },
  );
  return JSON.parse(response.contents);
}

async function main() {
  // No user provider, session, repository or GAS storage available.
  const identify = (id: string, token: string) =>
    new MicroServiceClient<ExpenseRouter>({
      url: "https://example.com/exec",
      queryPath: "rpc",
      metadataProviders: [clientMetadataProvider({ id, token })],
    }).call("identify", {});
  assert.equal(identify(id, token), id);
  assert.throws(() => identify("limited", limitedToken), {
    code: "FORBIDDEN",
    message: "Forbidden",
  });
  const app = workflow(token);
  assert.deepEqual(await submit(app, "s1"), { amount: 5000, ownerId: "alice" });
  assert.deepEqual(await submit(app, "s2"), { amount: 5000, ownerId: "bob" });
  assert.deepEqual(await submit(app, "s3"), {
    code: "FORBIDDEN",
    message: "Forbidden",
  });
  assert.deepEqual(await submit(workflow(token + "x"), "s1"), {
    code: "UNAUTHORIZED",
    message: "Unauthorized",
  });
}
void main();
