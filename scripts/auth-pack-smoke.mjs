import authApp from "../packages/auth-app/package.json" with { type: "json" };
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));

const rootDirectory = resolve(scriptDirectory, "..");

const sheetormVersion = process.env.GASBOOST_SHEETORM_VERSION ?? "^4.0.0";

const packages = [
  {
    name: "@gasboost/auth",
    directory: join(rootDirectory, "packages", "auth-core"),
    exports: [
      "UserDTO",
      "AccountDTO",
      "SessionDTO",
      "AppsScriptAuth",
      "JwtVerifier",
      "AppsScriptAuthPat",
      "TrustedClientVerifier",
      "AppsScriptAuthorization",
      "createAuthTables",
      "createAuthorizationTables",
    ],
    subpathExports: {
      "./authorization": ["AuthorizationPolicy"],
      "./errors": ["AUTH_ERROR_CODES", "AuthError"],
    },
  },
  {
    name: "@gasboost/auth-client",
    directory: join(rootDirectory, "packages", "auth-client"),
    peers: {
      "@gasboost/client": "^0.5.0 || ^0.6.0 || ^0.7.0 || ^0.8.0 || ^0.9.0",
    },
    exports: [
      "authCore",
      "authClient",
      "memoryAuthStorage",
      "localStorageAuthStorage",
      "sessionStorageAuthStorage",
    ],
    subpathExports: {
      "./appsscript": [
        "appsScriptAuth",
        "appsScriptAuthRemote",
        "authMetadataProvider",
        "jwtAuthMetadataProvider",
      ],
      "./service": ["clientMetadataProvider", "trustedUserMetadataProvider"],
      "./metadata": ["AUTH_METADATA_KEY", "isAuthMetadata"],
    },
  },
  {
    name: "@gasboost/auth-app",
    directory: join(rootDirectory, "packages", "auth-app"),
    exports: [
      "authentication",
      "jwtAuthentication",
      "authErrorHandler",
      "authorization",
      "authorizationHandlers",
      "handlers",
      "clientAuthentication",
      "clientAuthorization",
      "trustedUserAuthentication",
      "patAuthentication",
      "patHandlers",
    ],
    peers: {
      "@gasboost/app": "^5.5.0",
      "@gasboost/auth": "^0.16.0 || ^0.17.0 || ^0.18.0",
    },
  },
  {
    name: "@gasboost/auth-sheetorm",
    directory: join(rootDirectory, "packages", "auth-sheetorm"),
    exports: ["SheetOrmAuthRepository", "SheetOrmAuthorizationRepository"],
    peers: {
      "@gasboost/auth": "^0.15.0 || ^0.16.0 || ^0.17.0 || ^0.18.0",
      "@gasboost/sheetorm": "^3.1.0 || ^4.0.0",
    },
  },
  {
    name: "@gasboost/auth-realtime-firebase",
    directory: join(rootDirectory, "packages", "auth-realtime-firebase"),
    exports: ["FirebaseAuthHook", "firebaseAuthHandlers"],
    peers: {
      "@gasboost/app": "^5.2.0",
      "@gasboost/auth-app": "^0.12.0 || ^0.13.0",
    },
  },
];

const temporaryDirectory = mkdtempSync(join(tmpdir(), "gasboost-auth-pack-"));

const packageDirectory = join(temporaryDirectory, "packages");

const consumerDirectory = join(temporaryDirectory, "consumer");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? rootDirectory,
    encoding: "utf-8",
    stdio: options.capture ? "pipe" : "inherit",
  });

  if (result.status !== 0) {
    if (options.capture) {
      process.stderr.write(result.stdout ?? "");

      process.stderr.write(result.stderr ?? "");
    }

    throw new Error(`Command failed: ${command} ${args.join(" ")}`);
  }

  return result.stdout?.trim() ?? "";
}

function findTarball(packageName) {
  const prefix = packageName.replace(/^@/, "").replace("/", "-");

  const tarball = readdirSync(packageDirectory).find(
    (fileName) => fileName.startsWith(prefix) && fileName.endsWith(".tgz"),
  );

  if (!tarball) {
    throw new Error(`Tarball not found for ${packageName}`);
  }

  return join(packageDirectory, tarball);
}

function readPackedPackageJson(tarball) {
  const content = run("tar", ["-xOf", tarball, "package/package.json"], {
    capture: true,
  });

  return JSON.parse(content);
}

function ensureCommonJsPackage({ packageJson, packageName }) {
  if (packageJson.type !== "commonjs") {
    throw new Error(`${packageName} package type must be "commonjs"`);
  }
}

function ensurePeerDependencies({ packageJson, packageName, peers = {} }) {
  for (const [peerName, version] of Object.entries(peers)) {
    if (packageJson.dependencies?.[peerName] !== undefined) {
      throw new Error(
        `${packageName} must not include ${peerName} in dependencies`,
      );
    }

    if (packageJson.peerDependencies?.[peerName] !== version) {
      throw new Error(
        `${packageName} peerDependency ${peerName} must be "${version}"`,
      );
    }
  }
}

try {
  mkdirSync(packageDirectory, {
    recursive: true,
  });

  mkdirSync(consumerDirectory, {
    recursive: true,
  });

  for (const packageMetadata of packages) {
    run("pnpm", ["--filter", packageMetadata.name, "build"]);

    run("pnpm", ["pack", "--pack-destination", packageDirectory], {
      cwd: packageMetadata.directory,
    });
  }

  const tarballs = new Map(
    packages.map((packageMetadata) => [
      packageMetadata.name,
      findTarball(packageMetadata.name),
    ]),
  );

  for (const packageMetadata of packages) {
    const packageJson = readPackedPackageJson(
      tarballs.get(packageMetadata.name),
    );

    ensureCommonJsPackage({
      packageJson,
      packageName: packageMetadata.name,
    });

    ensurePeerDependencies({
      packageJson,
      packageName: packageMetadata.name,
      peers: packageMetadata.peers,
    });
  }

  // Overrides route unpublished packages to tarballs; verify the actual public
  // dependency contract before overrides can hide an incompatible auth version.
  const packedAuthClient = readPackedPackageJson(
    tarballs.get("@gasboost/auth-client"),
  );
  if (
    packedAuthClient.peerDependenciesMeta?.["@gasboost/client"]?.optional !==
    true
  ) {
    throw new Error("Auth Client must keep @gasboost/client an optional peer");
  }
  const packedAuth = readPackedPackageJson(tarballs.get("@gasboost/auth"));
  const packedApp = readPackedPackageJson(tarballs.get("@gasboost/auth-app"));
  if (
    packedApp.dependencies?.["@gasboost/auth-client"] !==
    `^${packedAuthClient.version}`
  ) {
    throw new Error("Auth App must depend on the packed Auth Client release");
  }
  const packedFirebase = readPackedPackageJson(
    tarballs.get("@gasboost/auth-realtime-firebase"),
  );
  if (packedFirebase.dependencies?.["@gasboost/auth"] !== packedAuth.version) {
    throw new Error(
      `Firebase adapter must depend on packed auth ${packedAuth.version}`,
    );
  }

  writeFileSync(
    join(consumerDirectory, "package.json"),
    JSON.stringify(
      {
        name: "auth-pack-smoke",
        private: true,
        dependencies: {
          "@gasboost/app": authApp.devDependencies["@gasboost/app"],
          "@gasboost/client": authApp.devDependencies["@gasboost/client"],
          "@types/node": "^26.4.1",
          "@types/google-apps-script": "^2.0.13",
          "@gasboost/auth": `file:${tarballs.get("@gasboost/auth")}`,
          "@gasboost/auth-app": `file:${tarballs.get("@gasboost/auth-app")}`,
          "@gasboost/auth-client": `file:${tarballs.get("@gasboost/auth-client")}`,
          "@gasboost/auth-realtime-firebase": `file:${tarballs.get(
            "@gasboost/auth-realtime-firebase",
          )}`,
          "@gasboost/auth-sheetorm": `file:${tarballs.get(
            "@gasboost/auth-sheetorm",
          )}`,
          "@gasboost/realtime-firebase": "^0.2.0",
          "@gasboost/sheetorm": sheetormVersion,
          "@gasboost/rls": "0.3.1",
          zod: "^4.5.4",
          typescript: "^7.0.0-dev.20260901",
        },
        pnpm: {
          overrides: Object.fromEntries(
            packages.map((packageMetadata) => [
              packageMetadata.name,
              `file:${tarballs.get(packageMetadata.name)}`,
            ]),
          ),
        },
      },
      null,
      2,
    ),
  );

  writeFileSync(
    join(consumerDirectory, "require.cjs"),
    packages
      .map(
        (packageMetadata) => `{
  const actual = ${packageMetadata.exports.length ? `require("${packageMetadata.name}")` : "{}"};
  for (const exportName of ${JSON.stringify(packageMetadata.exports)}) {
    if (actual[exportName] === undefined) {
      throw new Error("${packageMetadata.name} missing export " + exportName);
    }
  }
  for (const [subpath, exportNames] of Object.entries(${JSON.stringify(
    packageMetadata.subpathExports ?? {},
  )})) {
    const subpathActual = require("${packageMetadata.name}" + subpath.slice(1));
    for (const exportName of exportNames) {
      if (subpathActual[exportName] === undefined) {
        throw new Error("${packageMetadata.name}" + subpath + " missing export " + exportName);
      }
    }
  }
}`,
      )
      .join("\n\n"),
  );

  writeFileSync(
    join(consumerDirectory, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2020",
          module: "Node16",
          moduleResolution: "Node16",
          strict: true,
          esModuleInterop: true,
          skipLibCheck: true,
          types: ["node", "google-apps-script"],
        },
        include: ["index.ts", "trusted-client-service.ts"],
      },
      null,
      2,
    ),
  );

  writeFileSync(
    join(consumerDirectory, "index.ts"),
    `import { AppsScript, type InferAppsScript } from "@gasboost/app";
import {
  AUTH_METADATA_KEY,
  isAuthMetadata,
  type AuthMetadata,
} from "@gasboost/auth-client/metadata";

import {
  memoryAuthStorage,
  authClient,
  authCore,
  type AuthRemote,
  type AuthStorage,
  type ExternalAuth,
} from "@gasboost/auth-client";
import {
  appsScriptAuth,
  authMetadataProvider,
} from "@gasboost/auth-client/appsscript";
import { appsScriptClient } from "@gasboost/client";

import {
  AppsScriptAuth,
  createAuthTables,
} from "@gasboost/auth";

import {
  authentication,
  authErrorHandler,
  handlers,
  patAuthentication,
  patHandlers,
} from "@gasboost/auth-app";

import {
  FirebaseAuthHook,
  firebaseAuthHandlers,
} from "@gasboost/auth-realtime-firebase";

import {
  SheetOrmAuthRepository,
} from "@gasboost/auth-sheetorm";

import {
  SheetDB,
  SheetTable,
} from "@gasboost/sheetorm";

const definitions = createAuthTables({ pat: {} });

const tables = [
  new SheetTable({ ...definitions.user, dbId: "spreadsheet-id" }),
  new SheetTable({ ...definitions.account, dbId: "spreadsheet-id" }),
  new SheetTable({ ...definitions.passwordReset, dbId: "spreadsheet-id" }),
  new SheetTable({ ...definitions.pat, dbId: "spreadsheet-id" }),
] as const;

const db = new SheetDB({
  tables,
  gateway: {} as never,
  cacheService: {} as never,
  utilities: {} as never,
  ...{ lockService: {} as never },
});

const repository =
  new SheetOrmAuthRepository({
    db,
    schema: definitions.schema,
  });

const serviceAccount = { email: "service@example.com", privateKey: "server-only-key" };
const firebaseHook = new FirebaseAuthHook({
  serviceAccount,
  utilities: {} as never,
});

const serverAuth = new AppsScriptAuth({
  pat: { enabled: true },
  user: { data: ({ user }) => ({ permissions: ["staff:read"], employeeId: user.id }) },
  hooks: { afterSignIn: firebaseHook.afterSignIn },
  appsScript: {
    enabled: () => true,
    isSignupEnabled: () => true,
  },

  runtime: {
    cacheService: {} as never,
    propertiesService: {} as never,
    session: {} as never,
    utilities: {} as never,
  },

  repository,

  session: {
    storageType: "cache",
  },
});

// Compile registration, account linking, and the unchanged public SignUp contract.
const registeredUser = serverAuth.registration.appsScript({ name: "Admin", email: "admin@example.com" });
serverAuth.account.add(registeredUser.id, {
  provider: "emailPassword", email: "admin@example.com", password: "temporary-secret",
});
void serverAuth.account.add("user-id", { provider: "appsScript", email: "admin@example.com" });
// @ts-expect-error Registration requires an explicit target email
void serverAuth.registration.appsScript({ name: "Admin" });
// @ts-expect-error Email/password account requires a password
void serverAuth.account.add("user-id", { provider: "emailPassword", email: "admin@example.com" });
// @ts-expect-error Removed bootstrap-specific API
void serverAuth.registration.ensure({});
// @ts-expect-error Removed privileged effective-user API
void serverAuth.registration.ensureEffectiveUser({});
void serverAuth.signUp.appsScript({ name: "Visitor" });
// @ts-expect-error Public signup cannot select another user or email
void serverAuth.signUp.appsScript({ name: "Visitor", email: "other@example.com", userId: "other" });
const enabled: boolean = serverAuth.registration.methods.appsScript;
void enabled;

const metadata = {
  [AUTH_METADATA_KEY]: { token: "session-id" } satisfies AuthMetadata,
};
isAuthMetadata(metadata[AUTH_METADATA_KEY]);
// @ts-expect-error Firebase RPC requires authentication middleware
new AppsScript().calls(firebaseAuthHandlers(firebaseHook));
const app = new AppsScript()
  .use(authErrorHandler())
  .calls(handlers(serverAuth))
  .use(authentication(serverAuth))
  .calls(firebaseAuthHandlers(firebaseHook))
  .calls(patHandlers(serverAuth))
  .call("updateProfile", (input: { name: string }, context) => ({
    name: input.name,
    userId: context.state.get("session").userId,
  }));
new AppsScript().post((_request, context) => {
  const subjectId: string = context.state.get("principal").userId;
  const patId: string = context.state.get("pat").id;
  void [subjectId, patId];
  return {} as never;
}, [patAuthentication(serverAuth)]);
// @ts-expect-error Account administration is not exposed as public RPC
const forbiddenRpc: keyof InferAppsScript<typeof app> = "addAccount";
void forbiddenRpc;
// @ts-expect-error No account API is included in handlers
void handlers(serverAuth).account;
const input: InferAppsScript<typeof app>["updateProfile"]["input"] = { name: "Taro" };
void app.dispatch("updateProfile", input, metadata);
const storage: AuthStorage = memoryAuthStorage();
const { client, jobs } = appsScriptClient<InferAppsScript<typeof app>>({
  metadataProviders: [authMetadataProvider(storage)],
});
void jobs;
// Consumer SDK operations; the library only depends on ExternalAuth.
declare const firebaseAuth: {
  authStateReady(): Promise<void>;
  currentUser: { uid: string } | null;
};
declare function signInWithCustomToken(auth: typeof firebaseAuth, token: string): Promise<unknown>;
declare function firebaseSignOut(auth: typeof firebaseAuth): Promise<void>;
const externalAuth: ExternalAuth = {
  getUserId: async () => {
    await firebaseAuth.authStateReady();
    return firebaseAuth.currentUser?.uid ?? null;
  },
  signIn: async () => {
    const { customToken } = await client.issueFirebaseCustomToken();
    await signInWithCustomToken(firebaseAuth, customToken);
  },
  signOut: () => firebaseSignOut(firebaseAuth),
};
const auth = appsScriptAuth({ client, storage, externalAuth,
getUserId: (result) => result.session.userId,
hooks: {
  afterSignIn: async ({ hooks }) => {
    const customToken: string = hooks.customToken;
    // @ts-expect-error Firebase hook result remains string through the RPC client
    const invalid: number = hooks.customToken;
    void [customToken, invalid];
    await signInWithCustomToken(firebaseAuth, customToken);
  },
  afterSignOut: async () => {},
} });
async function hookResults() {
  const signedIn = await auth.signIn({ email: "user@example.com", password: "password" });
  const signedUp = await auth.signUp({ name: "Taro", email: "user@example.com", password: "password" });
  const appsScript = await auth.signUpAppsScript({ name: "Taro" });
  const tokens: string[] = [signedIn.hooks.customToken, signedUp.hooks.customToken, appsScript.hooks.customToken];
  const { session, synchronized } = await auth.sync();
  const id: string | undefined = session?.session.userId;
  const permissions: string[] | undefined = session?.user.data.permissions;
  const signedInPermissions: string[] = signedIn.user.data.permissions;
  // @ts-expect-error packed RPC DTOs exclude domain accounts
  void signedIn.user.accounts;
  // @ts-expect-error packed RPC DTOs exclude domain methods
  void signedIn.session.isExpired;
  // @ts-expect-error restored RPC DTOs exclude domain accounts
  void session?.user.accounts;
  // @ts-expect-error packed user data retains its inferred permissions type
  const invalidPermissions: number[] = signedIn.user.data.permissions;
  void [permissions, signedInPermissions, invalidPermissions];
  const matched: boolean = await auth.isSynced();
  // @ts-expect-error Consumer RPC accepts no client-supplied user ID
  void client.issueFirebaseCustomToken({ userId: "attacker" });
  void [id, synchronized, matched];
  return tokens;
}
void hookResults;
void auth.signIn({ email: "user@example.com", password: "password" });
void auth.signInAppsScript();
void auth.signUp({ name: "Taro", email: "user@example.com", password: "password" });
void auth.signUpAppsScript({ name: "Taro" });
void auth.restoreSession();
void auth.signOut();
void client.updateProfile({ name: "Taro" });
async function managePat() {
  const issued = await client.createPat({ name: "MCP", expiresAt: null, permissions: ["project:read"] });
  const token: string = issued.token;
  const stored = (await client.listPats())[0]!;
  const createdAt: string = stored.createdAt;
  // @ts-expect-error Only the create response contains the token.
  void stored.token;
  // @ts-expect-error No public response contains the digest.
  void issued.pat.tokenHash;
  await client.revokePat({ patId: stored.id });
  return { token, createdAt };
}
void managePat;
const remote: AuthRemote<{ token: string; user: null }, { email: string }, { name: string }> = {
  signIn: async () => ({ token: "token", user: null }),
  signUp: async () => ({ token: "token", user: null }),
  getSession: async () => null,
  signOut: async () => {},
};
authClient({ remote, storage });
authCore({ storage });
`,
  );

  run("pnpm", ["install", "--strict-peer-dependencies"], {
    cwd: consumerDirectory,
  });

  writeFileSync(
    join(consumerDirectory, "errors.cjs"),
    `const Module = require("node:module");
const originalLoad = Module._load;
Module._load = function(request, ...args) {
  if (request !== "@gasboost/auth/errors") throw new Error("Unexpected dependency: " + request);
  return originalLoad.call(this, request, ...args);
};
const { AuthError, AUTH_ERROR_CODES } = require("@gasboost/auth/errors");
const error = new AuthError({ code: AUTH_ERROR_CODES.INVALID_CREDENTIALS, message: "Invalid credentials" });
if (!(error instanceof Error) || error.code !== "INVALID_CREDENTIALS") throw new Error("Invalid auth error");
`,
  );
  writeFileSync(
    join(consumerDirectory, "rpc-errors.cjs"),
    `const assert = require("node:assert/strict");
let app;
let success;
let failure;
const runner = new Proxy({}, {
  get(_target, name) {
    if (name === "withSuccessHandler") return (callback) => { success = callback; return runner; };
    if (name === "withFailureHandler") return (callback) => { failure = callback; return runner; };
    return (...args) => app.dispatch(name, ...args).then(success, (error) => failure({ message: error.message }));
  },
});
globalThis.google = { script: { run: runner } };
const { AppsScript } = require("@gasboost/app");
const { AuthError, AUTH_ERROR_CODES } = require("@gasboost/auth/errors");
const { authErrorHandler } = require("@gasboost/auth-app");
const { appsScriptClient, AppsScriptRpcError } = require("@gasboost/client");
app = new AppsScript().use(authErrorHandler())
  .call("known", () => { throw new AuthError({ code: AUTH_ERROR_CODES.INVALID_CREDENTIALS, message: "Invalid credentials" }); })
  .call("unknown", () => { throw new Error("internal secret"); })
  .call("success", () => ({ ok: true }));
const { client } = appsScriptClient();
async function main() {
  await assert.rejects(client.known(), (error) => error instanceof AppsScriptRpcError && error.code === "INVALID_CREDENTIALS" && error.message === "Invalid credentials");
  await assert.rejects(client.unknown(), (error) => error instanceof AppsScriptRpcError && error.code === "INTERNAL_ERROR" && error.message === "An unexpected error occurred");
  assert.deepEqual(await client.success(), { ok: true });
}
main().catch((error) => { process.stderr.write(String(error)); process.exitCode = 1; });
`,
  );
  run("node", [join(consumerDirectory, "rpc-errors.cjs")]);
  run("node", [join(consumerDirectory, "errors.cjs")]);
  run("node", [join(consumerDirectory, "require.cjs")]);

  const rlsSmoke = join(consumerDirectory, "trusted-client-rls.cjs");
  copyFileSync(join(scriptDirectory, "trusted-client-rls.cjs"), rlsSmoke);
  run("node", [rlsSmoke]);

  // The npm tarball must carry the WASM and work across separate executions.
  const passwordSmoke = join(consumerDirectory, "password.cjs");
  writeFileSync(
    passwordSmoke,
    `const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { HashedPassword, Password } = require("@gasboost/auth");
const utilities = {
  getUuid: randomUUID,
  base64Decode: value => Buffer.from(value, "base64"),
  DigestAlgorithm: { SHA_256: "sha256" },
  computeDigest: (algorithm, value) => createHash(algorithm).update(value).digest(),
  newBlob: value => ({ getBytes: () => Buffer.from(value, "utf8") }),
};
function main() {
  const password = new Password("パスワード", utilities, "test-pepper", {
    memoryCost: 65536, timeCost: 3,
  });
  const encoded = process.argv[2];
  if (encoded === undefined) {
    process.stdout.write(password.hash().value);
    return;
  }
  const stored = new HashedPassword({ value: encoded });
  assert.match(encoded, /^\\$argon2id\\$v=19\\$m=65536,t=3,p=1\\$/);
  assert.equal(stored.verify(new Password("パスワード", utilities, "test-pepper")), true);
  assert.equal(stored.verify(new Password("wrong", utilities, "test-pepper")), false);
}
main();
`,
  );
  const encoded = run("node", [passwordSmoke], { capture: true });
  run("node", [passwordSmoke, encoded]);

  writeFileSync(
    join(consumerDirectory, "root-consumer.ts"),
    `import { AUTH_ERROR_CODES, AuthError, type AuthErrorCode } from "@gasboost/auth/errors";
const code: AuthErrorCode = AUTH_ERROR_CODES.UNAUTHORIZED;
new AuthError({ code, message: "Unauthorized" });
import { authCore, authClient, memoryAuthStorage, type AuthRemote, type AuthStorage } from "@gasboost/auth-client";
const storage: AuthStorage = memoryAuthStorage();
const remote: AuthRemote<{ token: string; user: null }, {}, {}> = {
  signIn: async () => ({ token: "token", user: null }),
  signUp: async () => ({ token: "token", user: null }),
  getSession: async () => null,
  signOut: async () => {},
};
authCore({ storage });
authClient({ remote, storage });
`,
  );
  writeFileSync(
    join(consumerDirectory, "tsconfig.root.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2020",
          lib: ["ES2020"],
          types: [],
          module: "Node16",
          moduleResolution: "Node16",
          strict: true,
          noEmit: true,
        },
        include: ["root-consumer.ts"],
      },
      null,
      2,
    ),
  );
  run(
    "pnpm",
    ["exec", "tsc", "-p", join(consumerDirectory, "tsconfig.root.json")],
    {
      cwd: consumerDirectory,
    },
  );

  copyFileSync(
    join(scriptDirectory, "trusted-client-service.ts"),
    join(consumerDirectory, "trusted-client-service.ts"),
  );
  run("pnpm", [
    "exec",
    "tsc",
    "-p",
    join(consumerDirectory, "tsconfig.json"),
  ]);

  run("node", [join(consumerDirectory, "trusted-client-service.js")]);

  process.stdout.write("Auth package smoke test passed.\n");
} finally {
  rmSync(temporaryDirectory, {
    recursive: true,
    force: true,
  });
}
