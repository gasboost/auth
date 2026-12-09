import { NodeUtilities } from "@gasboost/fake-node";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AppsScriptAuth,
  AppsScriptAuthPat,
  User,
  type PatRepository,
  type StoredPat,
} from "../../src";
import { publicApiFixture } from "../helpers/publicApi";

function fixture() {
  const rows = new Map<string, StoredPat>();
  const writes = {
    create: vi.fn((pat: StoredPat) => {
      rows.set(pat.id, pat);
      return undefined;
    }),
    revoke: vi.fn((id: string, revokedAt: Date) => {
      const pat = rows.get(id);
      if (pat?.revokedAt === null) rows.set(id, { ...pat, revokedAt });
      return undefined;
    }),
  };
  const repository: PatRepository = {
    ...writes,
    listByUserId: (id) => [...rows.values()].filter((pat) => pat.userId === id),
    findByTokenHash: (digest) =>
      [...rows.values()].find((pat) => pat.tokenHash === digest) ?? null,
  };
  const user = new User({ id: "user-1", name: "Taro", accounts: [] });
  const users = { find: vi.fn((id: string) => (id === user.id ? user : null)) };
  const utilities = new NodeUtilities();
  const getUuid = vi
    .spyOn(utilities, "getUuid")
    .mockReturnValue("11111111-2222-4333-8444-555555555555");
  const auth = new AppsScriptAuthPat(repository, users, utilities);
  return { auth, repository, rows, users, getUuid, writes };
}
const input = { name: "MCP", expiresAt: null, permissions: null };

afterEach(() => vi.useRealTimers());

describe("AppsScriptAuth PAT configuration", () => {
  it("is disabled by default and fails at setup if enabled without a repository", () => {
    const { config } = publicApiFixture();
    expect(new AppsScriptAuth(config).pat).toBeUndefined();
    expect(
      new AppsScriptAuth({ ...config, pat: { enabled: false } }).pat,
    ).toBeUndefined();
    expect(
      () => new AppsScriptAuth({ ...config, pat: { enabled: true } }),
    ).toThrow("PAT authentication requires a PAT repository");
    const { repository } = fixture();
    expect(
      new AppsScriptAuth({
        ...config,
        pat: { enabled: true },
        repository: { ...config.repository, pat: repository },
      }).pat,
    ).toBeInstanceOf(AppsScriptAuthPat);
  });
});

describe("AppsScriptAuthPat", () => {
  it("issues a 49-character token with one UUID and stores only its SHA-256 digest", () => {
    const { auth, rows, getUuid, writes } = fixture();
    const { token, pat } = auth.create("user-1", input);
    const digest =
      "6143b8adb873f00da385ff1f14329624166ef59971f9347d23829a756a3d33a0";
    expect(token).toBe("gasboost_pat_11111111-2222-4333-8444-555555555555");
    expect(token).toHaveLength(49);
    expect(getUuid).toHaveBeenCalledOnce();
    expect(rows.get(pat.id)).toEqual({ ...pat, tokenHash: digest });
    expect(pat.id).not.toContain(digest);
    expect(pat.id).not.toContain(token.slice(13));
    expect(JSON.stringify([...rows.values()])).not.toContain(token);
    expect(auth.verify(token)).toEqual(pat);
    expect(auth.verify(pat.id)).toBeNull();
    expect(auth.verify(digest)).toBeNull();
    expect(auth.list("user-1")).toEqual([pat]);
    expect(auth.list("user-2")).toEqual([]);
    expect(JSON.stringify(auth.list("user-1"))).not.toContain(digest);
    expect(writes.create).toHaveBeenCalledOnce();
    expect(writes.revoke).not.toHaveBeenCalled();
  });

  it("checks the expiration boundary and includes expired and revoked tokens in history", () => {
    vi.useFakeTimers();
    const time = Date.UTC(2026, 0, 1);
    vi.setSystemTime(time);
    const { auth } = fixture();
    const expiresAt = new Date(time + 1000);
    const { pat, token } = auth.create("user-1", {
      ...input,
      expiresAt,
      permissions: [],
    });
    vi.setSystemTime(time + 999);
    expect(auth.verify(token)?.permissions).toEqual([]);
    vi.setSystemTime(expiresAt);
    expect(auth.verify(token)).toBeNull();
    expect(auth.list("user-1")).toEqual([pat]);

    auth.revoke(pat.id);
    vi.setSystemTime(time + 2000);
    auth.revoke(pat.id);
    auth.revoke("missing");
    expect(auth.list("user-1")).toEqual([{ ...pat, revokedAt: expiresAt }]);
  });

  it("revokes a valid PAT immediately and stops accepting PATs for deleted users", () => {
    const { auth, users, getUuid } = fixture();
    const first = auth.create("user-1", input);
    getUuid.mockReturnValueOnce("22222222-2222-4333-8444-555555555555");
    const second = auth.create("user-1", input);
    auth.revoke(first.pat.id);
    expect(auth.verify(first.token)).toBeNull();
    expect(auth.verify(second.token)).not.toBeNull();
    users.find.mockReturnValue(null);
    expect(auth.verify(second.token)).toBeNull();
  });

  it.each([
    [{ ...input, name: " " }, "name"],
    [{ ...input, expiresAt: new Date(0) }, "expiration"],
    [{ ...input, expiresAt: new Date(NaN) }, "expiration"],
    [{ ...input, permissions: [""] }, "permissions"],
  ] as const)(
    "rejects invalid input %# before generating a token",
    (invalid, message) => {
      const { auth, getUuid, writes } = fixture();
      expect(() => auth.create("user-1", invalid)).toThrow(message);
      expect(getUuid).not.toHaveBeenCalled();
      expect(writes.create).not.toHaveBeenCalled();
    },
  );

  it("rejects an unknown user and malformed or unregistered credentials", () => {
    const { auth } = fixture();
    expect(() => auth.create("missing", input)).toThrow("User not found");
    expect(
      auth.verify("gasboost_pat_22222222-2222-4333-8444-555555555555"),
    ).toBeNull();
    expect(
      auth.verify("gasboost_pat_11111111-2222-4333-8444-555555555555\n"),
    ).toBeNull();
  });

  it("surfaces a backend failure without copying its sensitive diagnostic", () => {
    const { auth, repository } = fixture();
    const { token } = auth.create("user-1", input);
    vi.spyOn(repository, "findByTokenHash").mockImplementation((digest) => {
      throw new Error(digest);
    });
    expect(() => auth.verify(token)).toThrow(
      /^PAT repository operation failed$/,
    );
  });
});
