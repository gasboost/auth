import { AppsScript } from "@gasboost/app";
import type { JwtVerifier } from "@gasboost/auth";
import { describe, expect, it, vi } from "vitest";
import { authErrorHandler } from "../src/authErrorHandler";
import { jwtAuthentication } from "../src/jwtAuthentication";
import { authorization } from "../src/authorization";

describe("jwtAuthentication", () => {
  it("passes a verified sub to the existing authorization middleware", async () => {
    const verify = vi.fn((token: string) =>
      token === "access-token" ? { sub: "user-1" } : null,
    );
    const can = vi.fn(() => true);
    const app = new AppsScript()
      .use(authErrorHandler())
      .use(jwtAuthentication({ verify } as unknown as JwtVerifier))
      .use(authorization({ can }, { project: ["read"] } as const))
      .call(
        "readProject",
        (_: Record<string, never>, context) =>
          context.state.get("principal").userId,
      );
    const response = await app.dispatch(
      "readProject",
      {},
      { "@gasboost/auth": { token: "access-token" } },
    );
    expect(response.contents).toBe(JSON.stringify("user-1"));
    expect(can).toHaveBeenCalledWith("user-1", { project: ["read"] });
    await expect(
      app.dispatch(
        "readProject",
        {},
        { "@gasboost/auth": { token: "r1.session.nonce.sig" } },
      ),
    ).rejects.toThrow("UNAUTHORIZED");
  });
});
