import { describe, expect, it, vi } from "vitest";

import { EmailPasswordAuthConfig } from "../../src/authentication/EmailPasswordAuthentication";
import { NodeUtilities } from "@gasboost/fake-node";

describe("EmailPasswordAuthConfig", () => {
  it("デフォルトでは無効になる", () => {
    const config = new EmailPasswordAuthConfig({
      pepper: "",
    });

    expect(config.enabled).toBe(false);
    expect(config.isSignupEnabled).toBe(true);
  });

  it("pepper の省略と空文字を secret なしとして許容する", () => {
    for (const pepper of [undefined, ""]) {
      const config = new EmailPasswordAuthConfig({ enabled: true, pepper });
      expect(config.enabled).toBe(true);
      expect(config.pepper).toBe("");
      const password = config.createPassword("password", new NodeUtilities());
      expect(password.hash().verify(password)).toBe(true);
    }
  });

  it("有効でpepperがあれば生成できる", () => {
    const config = new EmailPasswordAuthConfig({
      enabled: true,
      pepper: "pepper",
    });

    expect(config.enabled).toBe(true);
    expect(config.pepper).toBe("pepper");
  });

  it("非空 pepper の空白を保持する", () => {
    const config = new EmailPasswordAuthConfig({
      enabled: true,
      pepper: " p ",
    });
    expect(config.pepper).toBe(" p ");
  });

  it("無効ならpepperが空でも生成できる", () => {
    expect(
      () =>
        new EmailPasswordAuthConfig({
          enabled: false,
          pepper: "",
        }),
    ).not.toThrow();
  });

  it("sign inが無効なら拒否する", () => {
    const config = new EmailPasswordAuthConfig({
      enabled: false,
      pepper: "",
    });

    expect(() => config.ensureSignInEnabled()).toThrow(
      "Email and password authentication is disabled",
    );
  });

  it("sign inが有効なら通過する", () => {
    const config = new EmailPasswordAuthConfig({
      enabled: true,
      pepper: "pepper",
    });

    expect(() => config.ensureSignInEnabled()).not.toThrow();
  });

  it("authenticationが無効ならsign upも拒否する", () => {
    const config = new EmailPasswordAuthConfig({
      enabled: false,
      isSignupEnabled: true,
      pepper: "",
    });

    expect(() => config.ensureSignUpEnabled()).toThrow(
      "Email and password authentication is disabled",
    );
  });

  it("sign upが無効なら拒否する", () => {
    const config = new EmailPasswordAuthConfig({
      enabled: true,
      isSignupEnabled: false,
      pepper: "pepper",
    });

    expect(() => config.ensureSignUpEnabled()).toThrow(
      "Email and password signup is disabled",
    );
  });

  it("authenticationとsign upが有効なら通過する", () => {
    const config = new EmailPasswordAuthConfig({
      enabled: true,
      isSignupEnabled: true,
      pepper: "pepper",
    });

    expect(() => config.ensureSignUpEnabled()).not.toThrow();
  });

  it("動的設定を構築時に読まず、操作ごとに評価して短絡する", () => {
    let enabled = false;
    const provider = vi.fn(() => enabled);
    const signup = vi.fn(() => true);
    const config = new EmailPasswordAuthConfig({
      enabled: provider,
      isSignupEnabled: signup,
      pepper: "pepper",
    });
    expect(provider).not.toHaveBeenCalled();
    expect(() => config.ensureSignUpEnabled()).toThrow(
      "authentication is disabled",
    );
    expect(provider).toHaveBeenCalledTimes(1);
    expect(signup).not.toHaveBeenCalled();
    enabled = true;
    config.ensureSignUpEnabled();
    expect(provider).toHaveBeenCalledTimes(2);
    expect(signup).toHaveBeenCalledTimes(1);
  });

  it("動的設定が有効になったときも pepper の省略を許容する", () => {
    let enabled = false;
    const config = new EmailPasswordAuthConfig({
      enabled: () => enabled,
    });
    expect(() => config.ensureSignInEnabled()).toThrow(
      "authentication is disabled",
    );
    enabled = true;
    expect(() => config.ensureSignInEnabled()).not.toThrow();
    expect(config.pepper).toBe("");
  });

  it("provider の例外と不正な戻り値を伝播する", () => {
    const error = new Error("settings unavailable");
    const throwing = new EmailPasswordAuthConfig({
      enabled: () => {
        throw error;
      },
      pepper: "pepper",
    });
    expect(() => throwing.ensureSignInEnabled()).toThrow(error);
    const invalid = new EmailPasswordAuthConfig({
      enabled: (() => 1) as unknown as () => boolean,
      pepper: "pepper",
    });
    expect(() => invalid.ensureSignInEnabled()).toThrow(TypeError);
  });

  it("Argon2idのデフォルトを使う", () => {
    expect(new EmailPasswordAuthConfig({ pepper: "" }).argon2).toEqual({
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  });

  it("許容する最大コストを設定できる", () => {
    const config = new EmailPasswordAuthConfig({
      pepper: "",
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    expect(config.argon2).toEqual({
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
  });

  it.each([
    ["memoryCost", 19455],
    ["memoryCost", 65537],
    ["memoryCost", 19456.5],
    ["timeCost", 1],
    ["timeCost", 4],
    ["timeCost", NaN],
    ["parallelism", 0],
    ["parallelism", 2],
  ] as const)("範囲外の %s (%s) を拒否する", (key, value) => {
    expect(
      () => new EmailPasswordAuthConfig({ pepper: "", [key]: value }),
    ).toThrow(`Invalid Argon2id ${key}`);
  });
});
