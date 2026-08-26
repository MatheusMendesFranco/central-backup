const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 600_000;
const DERIVED_KEY_BYTES = 32;
const SALT_BYTES = 16;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

async function derive(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS },
    key,
    DERIVED_KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

export function passwordPolicyError(password: string): string | null {
  if (password.length < 12) return "Use uma senha com pelo menos 12 caracteres.";
  if (password.length > 128) return "A senha deve ter no máximo 128 caracteres.";
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return "Inclua letras maiúsculas e minúsculas, número e símbolo.";
  }
  return null;
}

export async function hashPassword(password: string): Promise<{ hash: string; salt: string }> {
  const salt = randomBytes(SALT_BYTES);
  const derived = await derive(password, salt);
  return {
    hash: `pbkdf2-sha256:${PBKDF2_ITERATIONS}:${toBase64(derived)}`,
    salt: toBase64(salt),
  };
}

export async function verifyPassword(password: string, encodedHash: string, encodedSalt: string): Promise<boolean> {
  const [algorithm, iterations, expectedValue] = encodedHash.split(":");
  if (algorithm !== "pbkdf2-sha256" || Number(iterations) !== PBKDF2_ITERATIONS || !expectedValue || !encodedSalt) return false;
  try {
    const [actual, expected] = await Promise.all([
      derive(password, fromBase64(encodedSalt)),
      Promise.resolve(fromBase64(expectedValue)),
    ]);
    return constantTimeEqual(actual, expected);
  } catch {
    return false;
  }
}
