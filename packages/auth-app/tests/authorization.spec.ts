import { authErrorHandler } from "../src/authErrorHandler";
import { AUTH_METADATA_KEY } from "@gasboost/auth-client/metadata";

import {
  AppsScript,
  type AppsScriptContext,
  type AppsScriptMiddleware,
} from "@gasboost/app";
import { describe, expect, it, vi } from "vitest";
import { publicApiFixture } from "../../auth-core/tests/helpers/publicApi";

import { authentication, authorization } from "../src";
import type { AuthSession, SessionAuthState } from "../src/AuthState";

function createAuthentication(session: AuthSession | null) {
  return authentication({
    session: {
      get: vi.fn().mockReturnValue(session),
    },
  });
}

describe("authorization", () => {
  it.each(["get", "post"] as const)(
    "rejects an unauthenticated %s invocation before checking permissions",
    (method) => {
      const can = vi.fn();
      const handler = vi.fn();
      const app = new AppsScript()
        .use(authErrorHandler())
        // RPC authentication has no credentials to read from an HTTP invocation.
        .use(createAuthentication(null))
        .use(authorization({ can }, { project: ["read"] } as const));

      app[method](handler);
      expect(() =>
        method === "get" ? app.callGet({} as never) : app.callPost({} as never),
      ).toThrow(expect.objectContaining({ code: "UNAUTHORIZED" }));
      expect(can).not.toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    "checks permissions synchronously on POST for a subject set by HTTP authentication (allowed: %s)",
    (allowed) => {
      const { auth } = publicApiFixture();
      const { session } = auth.signUp.appsScript({ name: "Taro" });
      const authenticateHttp: AppsScriptMiddleware<
        Record<never, never>,
        SessionAuthState
      > = (context, next) => {
        const validated = auth.session.get(session.id);
        if (!validated) throw new Error("Expected a valid test session");
        context.state.set("session", validated);
        context.state.set("principal", {
          userId: validated.userId,
          permissions: null,
        });
        return next();
      };
      const can = vi.fn(() => allowed);
      const requirement = { project: ["read"] } as const;
      const output = {} as GoogleAppsScript.Content.TextOutput;
      const handler = vi.fn(
        (
          _request: unknown,
          context: AppsScriptContext<SessionAuthState, SessionAuthState>,
        ) => {
          const { id } = context.state.get("session");
          expect(auth.session.getWithUser(id)?.user.name).toBe("Taro");
          return output;
        },
      );
      const app = new AppsScript()
        .use(authErrorHandler())
        .use(authenticateHttp)
        .post(handler, [authorization({ can }, requirement)]);

      const callPost = () => app.callPost({} as never);
      if (allowed) {
        expect(callPost()).toBe(output);
        expect(handler).toHaveBeenCalledOnce();
      } else {
        expect(callPost).toThrow(
          expect.objectContaining({ code: "FORBIDDEN" }),
        );
        expect(handler).not.toHaveBeenCalled();
      }
      expect(can).toHaveBeenCalledExactlyOnceWith(session.userId, requirement);
    },
  );

  it("session.userIdを使ってauthorization serviceに委譲する", async () => {
    const session = {
      id: "session-1",
      userId: "user-1",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    };
    const can = vi.fn().mockReturnValue(true);
    const requirement = {
      project: ["update"],
    } as const;

    const app = new AppsScript()
      .use(authErrorHandler())
      .use(createAuthentication(session))
      .use(
        authorization(
          {
            can,
          },
          requirement,
        ),
      )
      .call("updateProject", () => {
        return {
          ok: true,
        };
      });

    const response = await app.dispatch("updateProject", undefined, {
      [AUTH_METADATA_KEY]: { token: "session-1" },
    });

    expect(can).toHaveBeenCalledWith("user-1", requirement);
    expect(response.contents).toBe(
      JSON.stringify({
        ok: true,
      }),
    );
  });

  it("authorization serviceがdenyした場合はForbiddenにする", async () => {
    const session = {
      id: "session-1",
      userId: "user-1",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    };

    const app = new AppsScript()
      .use(authErrorHandler())
      .use(createAuthentication(session))
      .use(
        authorization(
          {
            can: vi.fn().mockReturnValue(false),
          },
          {
            project: ["delete"],
          } as const,
        ),
      )
      .call("deleteProject", () => {
        return {
          ok: true,
        };
      });

    await expect(
      app.dispatch("deleteProject", undefined, {
        [AUTH_METADATA_KEY]: { token: "session-1" },
      }),
    ).rejects.toThrow("Forbidden");
  });
});
