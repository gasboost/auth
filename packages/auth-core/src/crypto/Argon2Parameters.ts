export type Argon2Parameters = {
  /** Argon2 working memory, in KiB. */
  memoryCost: number;
  timeCost: number;
  parallelism: number;
};

export const defaultArgon2Parameters: Readonly<Argon2Parameters> =
  Object.freeze({
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

const bounds = {
  memoryCost: [defaultArgon2Parameters.memoryCost, 65536],
  timeCost: [defaultArgon2Parameters.timeCost, 3],
  parallelism: [defaultArgon2Parameters.parallelism, 1],
} as const;

export function invalidArgon2Parameter(
  parameters: Argon2Parameters,
): keyof Argon2Parameters | undefined {
  for (const key of Object.keys(bounds) as (keyof Argon2Parameters)[]) {
    const [min, max] = bounds[key];
    const value = parameters[key];
    if (!Number.isInteger(value) || value < min || value > max) return key;
  }
}

export function resolveArgon2Parameters({
  memoryCost = defaultArgon2Parameters.memoryCost,
  timeCost = defaultArgon2Parameters.timeCost,
  parallelism = defaultArgon2Parameters.parallelism,
}: Partial<Argon2Parameters>): Readonly<Argon2Parameters> {
  const parameters = { memoryCost, timeCost, parallelism };
  const invalid = invalidArgon2Parameter(parameters);
  if (invalid) throw new Error(`Invalid Argon2id ${invalid}`);
  return Object.freeze(parameters);
}
