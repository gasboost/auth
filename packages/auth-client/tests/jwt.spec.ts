import { describe, expect, it, vi } from "vitest";
import { authClient } from "../src/client/authClient";
import { memoryAuthStorage } from "../src/core/AuthStorage";
import { jwtAuthMetadataProvider } from "../src/appsscript/authMetadataProvider";

type Session = { token: string; refreshToken: string; user: { id: string } };
const token = (expiresAt: number) =>
  `e30.${btoa(JSON.stringify({ exp: Math.floor(expiresAt / 1000) })).replace(/=/g, "")}.signature`;

function fixture() {
  const storage = memoryAuthStorage();
  let next = 0;
  const remote = {
    signIn: vi.fn(async (): Promise<Session> => ({
      token: token(Date.now() + 60_000),
      refreshToken: `refresh-${++next}`,
      user: { id: "user-1" },
    })),
    signUp: vi.fn(async (): Promise<Session> => ({
      token: token(Date.now() + 60_000),
      refreshToken: `refresh-${++next}`,
      user: { id: "user-1" },
    })),
    signOut: vi.fn(async () => {}),
    getSession: vi.fn(async () => null),
    refreshToken: vi.fn(async (): Promise<Session> => ({
      token: token(Date.now() + 60_000),
      refreshToken: `refresh-${++next}`,
      user: { id: "user-1" },
    })),
  };
  const auth = authClient({ remote, storage, jwt: { refreshLeewayMs: 5000 } });
  return { auth, remote, storage };
}

describe("JWT client", () => {
  it("keeps access tokens in memory and refreshes only near expiry", async () => {
    const { auth, remote, storage } = fixture();
    const first = await auth.signIn(undefined);
    expect(storage.get()).toBe(first.refreshToken);
    expect(await auth.getAccessToken()).toBe(first.token);
    expect(remote.refreshToken).not.toHaveBeenCalled();
    const metadata = jwtAuthMetadataProvider(auth);
    expect(await metadata()).toEqual({
      "@gasboost/auth": { token: first.token },
    });
    expect(storage.get()).toBe(first.refreshToken);
  });

  it("shares one refresh across concurrent RPCs and restores from storage", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    const [a, b, c] = await Promise.all([
      auth.getAccessToken(),
      auth.getAccessToken(),
      auth.getAccessToken(),
    ]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(remote.refreshToken).toHaveBeenCalledTimes(1);
    expect(storage.get()).toBe("refresh-1");
    const reload = authClient({ remote, storage, jwt: {} });
    await reload.restoreSession();
    expect(remote.refreshToken).toHaveBeenCalledWith("refresh-1");
    expect(reload.getToken()).toBeTruthy();
  });

  it("does not revive a session after sign out wins a refresh race", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    let resolve!: (value: Session) => void;
    remote.refreshToken.mockImplementationOnce(
      () =>
        new Promise<Session>((done) => {
          resolve = done;
        }),
    );
    const pending = auth.getAccessToken();
    await auth.signOut();
    resolve({
      token: token(Date.now() + 60_000),
      refreshToken: "refresh-late",
      user: { id: "user-1" },
    });
    expect(await pending).toBeNull();
    expect(storage.get()).toBeNull();
    expect(auth.getToken()).toBeNull();
  });

  it("preserves refresh state on network failure and clears it on confirmed rejection", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    remote.refreshToken.mockRejectedValueOnce(new Error("offline"));
    await expect(auth.getAccessToken()).rejects.toThrow("offline");
    expect(storage.get()).toBe("refresh-old");
    remote.refreshToken.mockRejectedValueOnce({ code: "UNAUTHORIZED" });
    await expect(auth.getAccessToken()).rejects.toEqual({
      code: "UNAUTHORIZED",
    });
    expect(storage.get()).toBeNull();
  });

  it("uses a newer token written by another tab after a refresh conflict", async () => {
    const { auth, remote, storage } = fixture();
    storage.set("refresh-old");
    remote.refreshToken.mockImplementationOnce(async () => {
      storage.set("refresh-other-tab");
      throw { code: "REFRESH_CONFLICT" };
    });
    expect(await auth.getAccessToken()).toBeTruthy();
    expect(remote.refreshToken).toHaveBeenNthCalledWith(2, "refresh-other-tab");
    expect(storage.get()).toBe("refresh-1");
  });

  it("does not repeatedly submit a token after rotated-token storage fails", async () => {
    const { remote } = fixture();
    let saved = "refresh-old";
    const storage = {
      get: () => saved,
      set: (_value: string) => {
        throw new Error("storage full");
      },
      remove: () => {
        saved = "";
      },
    };
    const auth = authClient({ remote, storage, jwt: {} });
    await expect(auth.getAccessToken()).rejects.toThrow("storage full");
    expect(remote.refreshToken).toHaveBeenCalledTimes(1);
    await expect(auth.getAccessToken()).rejects.toThrow("Re-login required");
    expect(remote.refreshToken).toHaveBeenCalledTimes(1);
  });
});
