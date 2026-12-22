/** Synchronous HS256 access-token issuer and verifier for GAS V8. */
export type JwtOptions = {
  /** Base64url of at least 32 cryptographically random bytes; keep server side. */
  secret: string;
  issuer: string;
  audience: string;
  /** Access-token lifetime in milliseconds. */
  expiresIn: number;
};

export type VerifiedJwt = {
  sub: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
};

function equalBytes(a: readonly number[], b: readonly number[]): boolean {
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return difference === 0;
}

export class JwtService {
  constructor(
    readonly options: JwtOptions,
    private readonly utilities: GoogleAppsScript.Utilities.Utilities,
  ) {
    if (
      !/^[A-Za-z0-9_-]{43,}$/.test(options.secret) ||
      utilities.base64DecodeWebSafe(options.secret).length < 32 ||
      !options.issuer ||
      !options.audience ||
      !Number.isSafeInteger(options.expiresIn) ||
      options.expiresIn < 1000
    ) {
      throw new Error("Invalid JWT configuration");
    }
  }

  private encode(value: unknown): string {
    return this.utilities
      .base64EncodeWebSafe(JSON.stringify(value))
      .replace(/=+$/, "");
  }

  private signature(value: string): number[] {
    return this.utilities.computeHmacSha256Signature(
      this.utilities.newBlob(value).getBytes(),
      this.utilities.base64DecodeWebSafe(this.options.secret),
    );
  }

  /** Used only for refresh-token provenance, never sent as a JWT. */
  signOpaque(value: string): string {
    return this.utilities
      .base64EncodeWebSafe(this.signature(value))
      .replace(/=+$/, "");
  }

  verifyOpaque(value: string, signature: string): boolean {
    try {
      return equalBytes(
        this.signature(value),
        this.utilities.base64DecodeWebSafe(signature),
      );
    } catch {
      return false;
    }
  }

  hash(value: string): string {
    return this.utilities
      .base64EncodeWebSafe(
        this.utilities.computeDigest(
          this.utilities.DigestAlgorithm.SHA_256,
          value,
        ),
      )
      .replace(/=+$/, "");
  }

  issue(sub: string, now = Date.now()): string {
    if (typeof sub !== "string" || !sub) throw new Error("Invalid JWT subject");
    const iat = Math.floor(now / 1000);
    const payload: VerifiedJwt = {
      sub,
      iss: this.options.issuer,
      aud: this.options.audience,
      iat,
      exp: Math.floor((now + this.options.expiresIn) / 1000),
      jti: this.utilities.getUuid(),
    };
    const message = `${this.encode({ alg: "HS256", typ: "JWT" })}.${this.encode(payload)}`;
    return `${message}.${this.signOpaque(message)}`;
  }

  verify(token: string, now = Date.now()): VerifiedJwt | null {
    if (typeof token !== "string" || token.length > 4096) return null;
    const parts = token.split(".");
    if (
      parts.length !== 3 ||
      parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))
    )
      return null;
    try {
      const header: unknown = JSON.parse(
        this.utilities
          .newBlob(this.utilities.base64DecodeWebSafe(parts[0]))
          .getDataAsString(),
      );
      const payload: unknown = JSON.parse(
        this.utilities
          .newBlob(this.utilities.base64DecodeWebSafe(parts[1]))
          .getDataAsString(),
      );
      if (
        typeof header !== "object" ||
        header === null ||
        Array.isArray(header) ||
        !("alg" in header) ||
        header.alg !== "HS256" ||
        !("typ" in header) ||
        header.typ !== "JWT" ||
        !this.verifyOpaque(`${parts[0]}.${parts[1]}`, parts[2]) ||
        typeof payload !== "object" ||
        payload === null ||
        Array.isArray(payload)
      )
        return null;
      const claims = payload as Record<string, unknown>;
      if (
        typeof claims.sub !== "string" ||
        !claims.sub ||
        claims.iss !== this.options.issuer ||
        claims.aud !== this.options.audience ||
        typeof claims.jti !== "string" ||
        !claims.jti ||
        !Number.isSafeInteger(claims.iat) ||
        !Number.isSafeInteger(claims.exp) ||
        (claims.iat as number) > Math.floor(now / 1000) ||
        (claims.exp as number) <= Math.floor(now / 1000) ||
        (claims.exp as number) <= (claims.iat as number)
      )
        return null;
      return claims as VerifiedJwt;
    } catch {
      return null;
    }
  }
}

/** Verification-only facade; construction performs no repository or storage I/O. */
export class JwtVerifier {
  private readonly service: JwtService;
  constructor(
    options: Omit<JwtOptions, "expiresIn">,
    utilities: GoogleAppsScript.Utilities.Utilities,
  ) {
    this.service = new JwtService({ ...options, expiresIn: 1000 }, utilities);
  }
  verify(token: string, now?: number): VerifiedJwt | null {
    return this.service.verify(token, now);
  }
}
