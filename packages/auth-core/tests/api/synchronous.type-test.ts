import { expectTypeOf } from "vitest";
import {
  AppsScriptAuth,
  AppsScriptAuthorization,
  type AppsScriptAuthRepository,
  type AfterSignInHook,
  type UserDataProvider,
  type AuthorizationRepository,
} from "../../src";
import type { PasswordResetDelivery } from "../../src/api/AppsScriptAuthPassword";
import type { AppsScriptSessionStorage } from "../../src/storage/AppsScriptSessionStorage";
import { AuthorizationPolicy } from "../../src/authorization/AuthorizationPolicy";

declare const config: Pick<
  ConstructorParameters<typeof AppsScriptAuth>[0],
  "repository" | "runtime" | "session"
>;
declare const authorizationRepository: AuthorizationRepository;

const auth = new AppsScriptAuth({
  ...config,
  emailPassword: {
    enabled: true,
    pepper: "pepper",
    passwordReset: { delivery: { send: () => undefined } },
  },
  hooks: { afterSignIn: () => ({ credential: "value" }) },
  user: { data: ({ user }) => ({ employeeId: user.id }) },
});

const signedIn = auth.signIn.email({ email: "a@example.com", password: "pw" });
expectTypeOf(signedIn.hooks.credential).toEqualTypeOf<string>();
expectTypeOf(signedIn.user.data.employeeId).toEqualTypeOf<string>();
expectTypeOf(auth.signUp.appsScript).returns.not.toExtend<
  PromiseLike<unknown>
>();
expectTypeOf(auth.session.getWithUser).returns.not.toExtend<
  PromiseLike<unknown>
>();
expectTypeOf(auth.signOut.execute).returns.toEqualTypeOf<void>();
expectTypeOf(auth.registration.email).returns.not.toExtend<
  PromiseLike<unknown>
>();
expectTypeOf(auth.account.add).returns.not.toExtend<PromiseLike<unknown>>();
expectTypeOf(auth.password.forgot).returns.toEqualTypeOf<void>();
expectTypeOf(auth.password.reset).returns.toEqualTypeOf<void>();

const authorization = new AppsScriptAuthorization({
  policy: new AuthorizationPolicy({ project: ["read"] }),
  repository: authorizationRepository,
});
expectTypeOf(authorization.can).returns.toEqualTypeOf<boolean>();
expectTypeOf(authorization.resolve).returns.toEqualTypeOf<
  readonly "project:read"[]
>();

const asyncUser: AppsScriptAuthRepository["user"] = {
  // @ts-expect-error Repository reads return domain values directly.
  find: async () => null,
  create: (user) => user,
};
const asyncCredential: AppsScriptAuthRepository["passwordCredential"] = {
  findByResetTokenHash: () => null,
  // @ts-expect-error A write must complete before returning.
  save: async () => {},
};
const asyncStorage: AppsScriptSessionStorage = {
  // @ts-expect-error A session write must complete before returning.
  save: async () => {},
  // @ts-expect-error Session lookup returns the session or null directly.
  get: async () => null,
  delete: () => undefined,
  cleanupExpired: () => undefined,
};
const asyncRole: AuthorizationRepository["role"] = {
  // @ts-expect-error Authorization inputs are read synchronously.
  findByUserId: async () => [],
  // @ts-expect-error Role assignment must complete before returning.
  assign: async () => {},
  revoke: () => undefined,
};
const asyncDelivery: PasswordResetDelivery = {
  // @ts-expect-error Password reset delivery completes synchronously.
  send: async () => {},
};

new AppsScriptAuth({
  ...config,
  // @ts-expect-error Hook result inference cannot accept a Promise.
  hooks: { afterSignIn: async () => ({ credential: "value" }) },
});
new AppsScriptAuth({
  ...config,
  // @ts-expect-error user.data inference cannot accept a Promise.
  user: { data: async () => ({ employeeId: "user-1" }) },
});
new AppsScriptAuth({
  ...config,
  // @ts-expect-error A provider cannot sometimes return a Promise.
  user: { data: ({ user }) => (user.id ? "value" : Promise.resolve("value")) },
});

// @ts-expect-error A void hook must complete before returning.
const asyncVoidHook: AfterSignInHook<void> = async () => {};
// @ts-expect-error Widening the provider result cannot accept a Promise.
const asyncUnknownProvider: UserDataProvider<unknown> = async () => ({});

void [
  asyncUser,
  asyncCredential,
  asyncStorage,
  asyncRole,
  asyncDelivery,
  asyncVoidHook,
  asyncUnknownProvider,
];
