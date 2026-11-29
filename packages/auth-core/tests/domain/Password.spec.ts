import { NodeUtilities } from "@gasboost/fake-node";
import { describe, expect, it, vi } from "vitest";

import { HashedPassword, Password } from "../../src/domain/Password";

// Generated independently with Node's crypto.argon2Sync using a fixed salt,
// the UTF-8 password below, and "pepper" as the Argon2 secret.
const phc =
  "$argon2id$v=19$m=19456,t=2,p=1$MDEyMzQ1Njc4OWFiY2RlZg$QWwalimCvEOv+3JjOF4100dORPmTWEvQH+ZaiXRO9D4";

describe("Argon2id passwords", () => {
  it("同じパスワードでもハッシュごとに異なるsaltを使う", async () => {
    const password = new Password("password", new NodeUtilities(), "pepper");
    const first = await password.hash();
    const second = await password.hash();

    for (const hash of [first, second]) {
      expect(hash.value).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      await expect(hash.verify(password)).resolves.toBe(true);
    }
    expect(first.value.split("$")[4]).not.toBe(second.value.split("$")[4]);
  });

  it("別実装で生成したPHCを復元して照合する", async () => {
    const utilities = new NodeUtilities();
    const stored = new HashedPassword({ value: phc });

    await expect(
      stored.verify(new Password("パス\0word", utilities, "pepper")),
    ).resolves.toBe(true);
    await expect(
      stored.verify(new Password("パス\0wrong", utilities, "pepper")),
    ).resolves.toBe(false);
    await expect(
      stored.verify(new Password("パス\0word", utilities, "wrong-pepper")),
    ).resolves.toBe(false);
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
  ])("不正なPHCをWASM呼び出し前に拒否する (%s)", async (value) => {
    const utilities = new NodeUtilities();
    const encode = vi.spyOn(utilities, "newBlob");
    await expect(
      new HashedPassword({ value }).verify(
        new Password("password", utilities, "pepper"),
      ),
    ).resolves.toBe(false);
    expect(encode).not.toHaveBeenCalled();
  });
});
