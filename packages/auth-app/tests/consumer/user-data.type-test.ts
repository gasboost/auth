import { AppsScript, type InferAppsScript } from "@gasboost/app";
import { AppsScriptAuth } from "@gasboost/auth";
import { handlers } from "../../src";

declare const config: Pick<
  ConstructorParameters<typeof AppsScriptAuth>[0],
  "repository" | "runtime" | "session"
>;
const syncAuth = new AppsScriptAuth({
  ...config,
  user: {
    data: ({ user }) => ({ permissions: ["staff:read"], employeeId: user.id }),
  },
});
const app = new AppsScript().calls(handlers(syncAuth));
export type UserDataApp = InferAppsScript<typeof app>;
void app;
