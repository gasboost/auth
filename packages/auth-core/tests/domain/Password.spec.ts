import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it, vi } from "vitest";

import { HashedPassword, Password } from "../../src/domain/Password";

// Generated independently with Node's crypto.argon2Sync using a fixed salt,
// the UTF-8 password below, and "pepper" as the Argon2 secret.
const phc =
  "$argon2id$v=19$m=19456,t=2,p=1$MDEyMzQ1Njc4OWFiY2RlZg$QWwalimCvEOv+3JjOF4100dORPmTWEvQH+ZaiXRO9D4";

describe("Argon2id passwords", () => {
  it("pepper 省略と空文字を同じ secret なしとして扱う", () => {
    const utilities = new NodeUtilities();
    const withoutPepper = new Password("password", utilities);
    const emptyPepper = new Password("password", utilities, "");
    const stored = withoutPepper.hash();

    expect(stored.verify(withoutPepper)).toBe(true);
    expect(stored.verify(emptyPepper)).toBe(true);
    expect(stored.verify(new Password("password", utilities, "pepper"))).toBe(
      false,
    );
    expect(stored.verify(new Password("wrong", utilities))).toBe(false);
  });

  it("非空 pepper を加工せず照合に用いる", () => {
    const utilities = new NodeUtilities();
    const stored = new Password("password", utilities, " pepper ").hash();
    expect(stored.verify(new Password("password", utilities, " pepper "))).toBe(
      true,
    );
    expect(stored.verify(new Password("password", utilities, "pepper"))).toBe(
      false,
    );
  });

  it("同じパスワードでもハッシュごとに異なるsaltを使う", () => {
    const password = new Password("password", new NodeUtilities(), "pepper");
    const first = password.hash();
    const second = password.hash();

    for (const hash of [first, second]) {
      expect(hash.value).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      expect(hash.verify(password)).toBe(true);
    }
    expect(first.value.split("$")[4]).not.toBe(second.value.split("$")[4]);
  });

  it("別実装で生成したPHCを復元して照合する", () => {
    const utilities = new NodeUtilities();
    const stored = new HashedPassword({ value: phc });

    expect(stored.verify(new Password("パス\0word", utilities, "pepper"))).toBe(
      true,
    );
    expect(
      stored.verify(new Password("パス\0wrong", utilities, "pepper")),
    ).toBe(false);
    expect(
      stored.verify(new Password("パス\0word", utilities, "wrong-pepper")),
    ).toBe(false);
  });

  it.each([
    "0".repeat(64),
    phc.replace("argon2id", "argon2i"),
    phc.replace("v=19", "v=16"),
    phc.replace("19456", "19455"),
    phc.replace("19456", "65537"),
    phc.replace("19456", "9".repeat(200)),
    phc.replace("t=2", "t=1"),
    phc.replace("t=2", "t=4"),
    phc.replace("p=1", "p=2"),
    phc.slice(0, -1) + "5",
    phc + "\n",
    phc + "=",
  ])("不正なPHCをWASM呼び出し前に拒否する (%s)", (value) => {
    const utilities = new NodeUtilities();
    const encode = vi.spyOn(utilities, "newBlob");
    expect(
      new HashedPassword({ value }).verify(
        new Password("password", utilities, "pepper"),
      ),
    ).toBe(false);
    expect(encode).not.toHaveBeenCalled();
  });
});
