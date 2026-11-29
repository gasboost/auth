import { argon2Wasm } from "./argon2Wasm";
import type { Argon2Parameters } from "./Argon2Parameters";

type Utilities = GoogleAppsScript.Utilities.Utilities;

const ARGON2_ID = 2;
const VERSION = 0x13;
const VERIFY_MISMATCH = -35;
const PAGE_BYTES = 64 * 1024;
const MAX_HEAP_BYTES = 80 * 1024 * 1024;
const HASH_LENGTH = 32;
const SALT_LENGTH = 16;

// The names and signatures match argon2-browser@1.18.0 dist/argon2.js.
interface Argon2Exports extends WebAssembly.Exports {
  c: WebAssembly.Memory;
  d(): void; // __wasm_call_ctors
  f(size: number): number; // malloc
  g(pointer: number): void; // free
  j(
    time: number,
    memory: number,
    parallelism: number,
    saltLength: number,
    hashLength: number,
    type: number,
  ): number; // argon2_encodedlen
  l(
    time: number,
    memory: number,
    parallelism: number,
    password: number,
    passwordLength: number,
    salt: number,
    saltLength: number,
    hash: number,
    hashLength: number,
    encoded: number,
    encodedLength: number,
    type: number,
    secret: number,
    secretLength: number,
    ad: number,
    adLength: number,
    version: number,
  ): number; // argon2_hash_ext
  m(
    encoded: number,
    password: number,
    passwordLength: number,
    secret: number,
    secretLength: number,
    ad: number,
    adLength: number,
    type: number,
  ): number; // argon2_verify_ext
}

let compiledModule: WebAssembly.Module | undefined;

function withArgon2<T>(
  utilities: Utilities,
  run: (api: Argon2Exports, allocate: (bytes: Uint8Array) => number) => T,
): T {
  if (typeof WebAssembly === "undefined") {
    throw new Error("Argon2id requires a runtime with WebAssembly support");
  }
  if (!compiledModule) {
    compiledModule = new WebAssembly.Module(
      Uint8Array.from(utilities.base64Decode(argon2Wasm)),
    );
  }

  // Each operation owns its heap. Cache only the compiled module so a large
  // linear memory is eligible for collection as soon as the operation returns.
  const instance = new WebAssembly.Instance(compiledModule, {
    a: {
      a(destination: number, source: number, length: number) {
        new Uint8Array(api.c.buffer).copyWithin(
          destination,
          source,
          source + length,
        );
      },
      b(requestedBytes: number) {
        const pages = Math.ceil(
          (requestedBytes - api.c.buffer.byteLength) / PAGE_BYTES,
        );
        if (requestedBytes > MAX_HEAP_BYTES) return 0;
        if (pages <= 0) return 1;
        try {
          api.c.grow(pages);
          return 1;
        } catch {
          return 0;
        }
      },
    },
  });
  const api = instance.exports as Argon2Exports;
  api.d();

  const allocations: { pointer: number; length: number }[] = [];
  const allocate = (bytes: Uint8Array): number => {
    const pointer = api.f(bytes.length || 1);
    if (!pointer) throw new Error("Argon2id WASM allocation failed");
    allocations.push({ pointer, length: bytes.length });
    new Uint8Array(api.c.buffer).set(bytes, pointer);
    return pointer;
  };

  try {
    return run(api, allocate);
  } finally {
    const heap = new Uint8Array(api.c.buffer);
    for (const { pointer, length } of allocations) {
      heap.fill(0, pointer, pointer + length);
      api.g(pointer);
    }
  }
}

export function hashArgon2id(
  utilities: Utilities,
  parameters: Argon2Parameters,
  password: Uint8Array,
  secret: Uint8Array,
): string {
  // Google documents getUuid() as equivalent to Java UUID.randomUUID().
  // Hash two independently generated UUIDs down to a 16-byte salt.
  const salt = Uint8Array.from(
    utilities
      .computeDigest(
        utilities.DigestAlgorithm.SHA_256,
        utilities.getUuid() + utilities.getUuid(),
      )
      .slice(0, SALT_LENGTH),
  );
  const { timeCost, memoryCost, parallelism } = parameters;

  return withArgon2(utilities, (api, allocate) => {
    const passwordPointer = allocate(password);
    const secretPointer = allocate(secret);
    const saltPointer = allocate(salt);
    const hashPointer = allocate(new Uint8Array(HASH_LENGTH));
    const encodedLength = api.j(
      timeCost,
      memoryCost,
      parallelism,
      salt.length,
      HASH_LENGTH,
      ARGON2_ID,
    );
    const encoded = allocate(new Uint8Array(encodedLength));
    const result = api.l(
      timeCost,
      memoryCost,
      parallelism,
      passwordPointer,
      password.length,
      saltPointer,
      salt.length,
      hashPointer,
      HASH_LENGTH,
      encoded,
      encodedLength,
      ARGON2_ID,
      secretPointer,
      secret.length,
      0,
      0,
      VERSION,
    );
    if (result !== 0) throw new Error(`Argon2id hash failed (${result})`);

    // The encoded output is ASCII and terminated by a zero byte.
    const bytes = new Uint8Array(api.c.buffer, encoded, encodedLength);
    return String.fromCharCode(...bytes.subarray(0, bytes.indexOf(0)));
  });
}

export function verifyArgon2id(
  utilities: Utilities,
  encoded: string,
  password: Uint8Array,
  secret: Uint8Array,
): boolean {
  return withArgon2(utilities, (api, allocate) => {
    const phc = new Uint8Array(encoded.length + 1);
    for (let index = 0; index < encoded.length; index++) {
      phc[index] = encoded.charCodeAt(index);
    }
    const result = api.m(
      allocate(phc),
      allocate(password),
      password.length,
      allocate(secret),
      secret.length,
      0,
      0,
      ARGON2_ID,
    );
    if (result === VERIFY_MISMATCH) return false;
    if (result !== 0)
      throw new Error(`Argon2id verification failed (${result})`);
    return true;
  });
}
