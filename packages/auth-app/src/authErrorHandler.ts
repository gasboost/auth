import { AppsScriptError, type AppsScriptMiddleware } from "@gasboost/app";
import { AuthError } from "@gasboost/auth/errors";

function rethrowAuthError(error: unknown): never {
  if (error instanceof AuthError) {
    throw new AppsScriptError({ code: error.code, message: error.message });
  }
  throw error;
}

/** Register before the handlers whose auth failures should be exposed. */
export function authErrorHandler(): AppsScriptMiddleware {
  return (_context, next) => {
    try {
      const result = next();
      if (typeof (result as PromiseLike<unknown> | null)?.then === "function") {
        return Promise.resolve(result).catch(rethrowAuthError);
      }
      return result;
    } catch (error) {
      rethrowAuthError(error);
    }
  };
}
