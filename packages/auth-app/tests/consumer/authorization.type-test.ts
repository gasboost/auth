import {
  type AppsScriptAuth,
  AppsScriptAuthorization,
  type AuthorizationRepository,
} from "@gasboost/auth";
import { AuthorizationPolicy } from "@gasboost/auth/authorization";
import { authorization, clientAuthorization } from "../../src";

declare const repository: AuthorizationRepository;
const service = new AppsScriptAuthorization({
  policy: new AuthorizationPolicy({ project: ["read", "update"] }),
  repository,
});

authorization(service, { project: ["read"] });
// @ts-expect-error Permissions come from the service's policy.
authorization(service, { project: ["delete"] });
// @ts-expect-error Permissions must be checked synchronously.
authorization({ can: async () => true }, { project: ["read"] });

declare const auth: AppsScriptAuth;
const policy = new AuthorizationPolicy({
  project: ["read", "update"],
}).linkRole("reader", { project: ["read"] });
clientAuthorization(auth, policy, { project: ["read", "update"] });
// @ts-expect-error Unknown action.
clientAuthorization(auth, policy, { project: ["delete"] });
// @ts-expect-error Unknown resource.
clientAuthorization(auth, policy, { other: ["read"] });
// @ts-expect-error A requirement is a resource/action map.
clientAuthorization(auth, policy, "project:read");
