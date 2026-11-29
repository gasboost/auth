import { hashArgon2id, verifyArgon2id } from "../crypto/Argon2";
import {
  type Argon2Parameters,
  invalidArgon2Parameter,
  resolveArgon2Parameters,
} from "../crypto/Argon2Parameters";

// Argon2id v19, with canonical unpadded Base64 for our 16-byte salt and
// 32-byte hash. Bound the decimal fields before parsing or allocating WASM.
const maxPhcLength = 97;
const phcPattern =
  /^\$argon2id\$v=19\$m=([1-9][0-9]{0,4}),t=([1-9]),p=([1-9])\$[A-Za-z0-9+/]{21}[AQgw]\$[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]$/;

export class Password {
  private readonly parameters: Argon2Parameters;

  constructor(
    public readonly value: string,
    private readonly utilities: GoogleAppsScript.Utilities.Utilities,
    private readonly pepper: string,
    parameters: Partial<Argon2Parameters> = {},
  ) {
    this.parameters = resolveArgon2Parameters(parameters);
  }

  async hash(): Promise<HashedPassword> {
    return this.withBytes(
      (password, secret) =>
        new HashedPassword({
          value: hashArgon2id(
            this.utilities,
            this.parameters,
            password,
            secret,
          ),
        }),
    );
  }

  async verify(encoded: string): Promise<boolean> {
    // Reject oversized or malformed stored credentials before loading WASM.
    if (encoded.length > maxPhcLength) return false;
    const match = phcPattern.exec(encoded);
    if (!match || match[0] !== encoded) return false;

    const [, memoryCost, timeCost, parallelism] = match;
    if (
      invalidArgon2Parameter({
        memoryCost: Number(memoryCost),
        timeCost: Number(timeCost),
        parallelism: Number(parallelism),
      })
    )
      return false;

    return this.withBytes((password, secret) =>
      verifyArgon2id(this.utilities, encoded, password, secret),
    );
  }

  private withBytes<T>(
    run: (password: Uint8Array, secret: Uint8Array) => T,
  ): T {
    const password = Uint8Array.from(
      this.utilities.newBlob(this.value).getBytes(),
    );
    try {
      const secret = Uint8Array.from(
        this.utilities.newBlob(this.pepper).getBytes(),
      );
      try {
        return run(password, secret);
      } finally {
        secret.fill(0);
      }
    } finally {
      password.fill(0);
    }
  }
}

export class HashedPassword {
  public readonly value: string;

  constructor({ value }: { value: string }) {
    this.value = value;
  }

  async verify(password: Password): Promise<boolean> {
    return password.verify(this.value);
  }
}
