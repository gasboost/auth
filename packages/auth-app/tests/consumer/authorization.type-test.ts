import {
  AppsScriptAuthorization,
  type AuthorizationRepository,
} from "@gasboost/auth";
import { AuthorizationPolicy } from "@gasboost/auth/authorization";
import { authorization } from "../../src";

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
