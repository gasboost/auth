// Runs inside the packed consumer with each supported SheetORM version.
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { AppsScript } = require("@gasboost/app");
const { AuthorizationPolicy } = require("@gasboost/auth/authorization");
const { TrustedClientVerifier } = require("@gasboost/auth");
const {
  authErrorHandler,
  authorization,
  clientAuthentication,
  clientAuthorization,
  trustedUserAuthentication,
} = require("@gasboost/auth-app");
const {
  clientMetadataProvider,
  trustedUserMetadataProvider,
} = require("@gasboost/auth-client/service");
const { column, eq, principal, RowLevelSecurity } = require("@gasboost/rls");
const { SheetDB, SheetTable } = require("@gasboost/sheetorm");
const { z } = require("zod");

const token = randomBytes(32).toString("hex");
const id = "workflow";
const utilities = {
  DigestAlgorithm: { SHA_256: "sha256" },
  computeDigest: (algorithm, value) =>
    Array.from(createHash(algorithm).update(value).digest()),
};
const clientPolicy = new AuthorizationPolicy({ expense: ["read"] });
const trustedClient = new TrustedClientVerifier(
  [
    {
      id,
      permissions: ["expense:read"],
      tokenHash: createHash("sha256").update(token).digest("hex"),
    },
  ],
  utilities,
);
const table = new SheetTable({
  dbId: "db",
  name: "expenses",
  schema: z.object({ id: z.string(), owner: z.string() }),
  primaryKey: "id",
});
const policy = new RowLevelSecurity({
  table,
  select: {
    using: eq(
      column(table, "owner"),
      principal(z.object({ userId: z.string() }), "userId"),
    ),
  },
});
const rows = [
  { id: "1", owner: "alice" },
  { id: "2", owner: "bob" },
];
const gateway = {
  table() {},
  read: () => rows,
  readMany: () => new Map([["db:expenses", rows]]),
};
const app = new AppsScript().post(
  (_, context) => {
    const db = new SheetDB({
      tables: [table],
      gateway,
      cacheService: { getScriptCache: () => ({}) },
      utilities,
      principal: context.state.get("principal"),
      rowLevelSecurity: [policy],
    });
    return db.table("expenses").find();
  },
  [
    authErrorHandler(),
    clientAuthentication({ trustedClient }),
    clientAuthorization({ trustedClient }, clientPolicy, { expense: ["read"] }),
    trustedUserAuthentication(),
    authorization(
      { can: (userId) => userId === "alice" || userId === "bob" },
      { expense: ["read"] },
    ),
  ],
);
const credentials = clientMetadataProvider({ id, token });
function read(userId) {
  const user = trustedUserMetadataProvider(() => userId);
  const metadata = { ...credentials(), ...user() };
  return app.callPost({
    postData: { contents: JSON.stringify({ input: {}, metadata }) },
  });
}
assert.deepEqual(read("alice"), [{ id: "1", owner: "alice" }]);
assert.deepEqual(read("bob"), [{ id: "2", owner: "bob" }]);
assert.throws(() => read("blocked"), { code: "FORBIDDEN" });
