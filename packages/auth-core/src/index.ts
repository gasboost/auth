export {
  TrustedClientVerifier,
  type TrustedClient,
} from "./api/TrustedClientVerifier";
export { AppsScriptAuth } from "./AppsScriptAuth";
export {
  JwtService,
  JwtVerifier,
  type JwtOptions,
  type VerifiedJwt,
} from "./jwt/JwtService";
export { RefreshService } from "./jwt/RefreshService";
export { AppsScriptAuthorization } from "./authorization/AppsScriptAuthorization";

export type { AppsScriptAuthRepository } from "./storage/AppsScriptAuthRepository";
export type { AuthorizationRepository } from "./authorization/AuthorizationRepository";
export type {
  EffectivePermissions,
  PermissionEffect,
  PermissionOf,
  PermissionRequirement,
  PermissionStatement,
  StoredPermissionOverride,
} from "./authorization/AuthorizationPolicy";

export type {
  AuthSchema,
  AuthSchemaOptions,
  PatSchema,
} from "./schema/AuthSchema";
export { createAuthTables } from "./schema/createAuthTables";
export type {
  AuthorizationSchema,
  AuthorizationSchemaOptions,
} from "./schema/AuthorizationSchema";
export { createAuthorizationTables } from "./schema/createAuthorizationTables";

export { authPattern, type AuthPattern } from "./AuthPattern";

export { Account } from "./domain/Account";
export { User } from "./domain/User";
export { Session, type SessionId } from "./domain/Session";
export type { AppsScriptSessionStorage } from "./storage/AppsScriptSessionStorage";

export { HashedPassword, Password } from "./domain/Password";
export { PasswordCredential } from "./domain/PasswordCredential";
export { PasswordReset } from "./domain/PasswordReset";

export { AppsScriptIdentity } from "./identity/AppsScriptIdentity";
export { EmailPasswordIdentity } from "./identity/EmailPasswordIdentity";

export type {
  AfterSignInContext,
  AfterSignInHook,
  AuthHooks,
} from "./hooks/AuthHooks";

export type { AddAccountInput } from "./api/AppsScriptAuthAccount";

export type { AuthenticatedUser, UserDataProvider } from "./api/UserData";

export { UserDTO } from "./dto/UserDTO";
export { AccountDTO } from "./dto/AccountDTO";
export { SessionDTO } from "./dto/SessionDTO";

export {
  AppsScriptAuthPat,
  type CreatePatInput,
  type CreatePatResult,
} from "./api/AppsScriptAuthPat";
export type { PatDTO } from "./dto/PatDTO";
export type { PatRepository, StoredPat } from "./storage/PatRepository";
