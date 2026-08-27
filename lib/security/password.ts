import { compare, hash } from "bcryptjs";

const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 600_000;
const BCRYPT_COST = 12;
const DERIVED_KEY_BYTES = 32;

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
  return { hash: await hash(password, BCRYPT_COST), salt: "" };
}

export async function verifyPassword(password: string, encodedHash: string, encodedSalt: string): Promise<boolean> {
  if (encodedHash.startsWith("$2a$") || encodedHash.startsWith("$2b$") || encodedHash.startsWith("$2y$")) {
    try {
      return await compare(password, encodedHash);
    } catch {
      return false;
    }
  }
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

export function generateTemporaryPassword(length = 28): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*-_";
  const size = Math.max(24, length);
  const bytes = randomBytes(size);
  const characters = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]);
  characters[0] = "N";
  characters[1] = "x";
  characters[2] = "7";
  characters[3] = "!";
  return characters.join("");
}

export function isModernPasswordHash(encodedHash: string): boolean {
  return /^\$2[aby]\$12\$/.test(encodedHash);
}
