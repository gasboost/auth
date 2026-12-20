import { describe, expect, it, vi } from "vitest";

import { AppsScriptAuthenticationConfig } from "../../src/authentication/AppsScriptAuthentication";

describe("AppsScriptAuthenticationConfig", () => {
  it("デフォルトでは無効になる", () => {
    const config = new AppsScriptAuthenticationConfig({});

    expect(config.enabled).toBe(false);
    expect(config.isSignupEnabled).toBe(true);
  });

  it("sign inが無効なら拒否する", () => {
    const config = new AppsScriptAuthenticationConfig({
      enabled: false,
    });

    expect(() => config.ensureSignInEnabled()).toThrow(
      "Apps Script authentication is disabled",
    );
  });

  it("sign inが有効なら通過する", () => {
    const config = new AppsScriptAuthenticationConfig({
      enabled: true,
    });

    expect(() => config.ensureSignInEnabled()).not.toThrow();
  });

  it("authenticationが無効ならsign upも拒否する", () => {
    const config = new AppsScriptAuthenticationConfig({
      enabled: false,
      isSignupEnabled: true,
    });

    expect(() => config.ensureSignUpEnabled()).toThrow(
      "Apps Script authentication is disabled",
    );
  });

  it("sign upが無効なら拒否する", () => {
    const config = new AppsScriptAuthenticationConfig({
      enabled: true,
      isSignupEnabled: false,
    });

    expect(() => config.ensureSignUpEnabled()).toThrow(
      "Apps Script signup is disabled",
    );
  });

  it("authenticationとsign upが有効なら通過する", () => {
    const config = new AppsScriptAuthenticationConfig({
      enabled: true,
      isSignupEnabled: true,
    });

    expect(() => config.ensureSignUpEnabled()).not.toThrow();
  });

  it("設定を構築時に評価せず、操作ごとに再評価する", () => {
    let enabled = false;
    const provider = vi.fn(() => enabled);
    const signup = vi.fn(() => true);
    const config = new AppsScriptAuthenticationConfig({
      enabled: provider,
      isSignupEnabled: signup,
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

  it("provider の例外と不正な戻り値を伝播する", () => {
    const error = new Error("settings unavailable");
    const throwing = new AppsScriptAuthenticationConfig({
      enabled: () => {
        throw error;
      },
    });
    expect(() => throwing.ensureSignInEnabled()).toThrow(error);
    const invalid = new AppsScriptAuthenticationConfig({
      enabled: (() => "true") as unknown as () => boolean,
    });
    expect(() => invalid.ensureSignInEnabled()).toThrow(TypeError);
  });
});
