// A one off helper for creating the first users and devices by hand,
// since Section 9.1's endpoint table has no public signup endpoint.
// Prints a password hash in the same format src/passwords.ts verifies,
// for pasting into an INSERT statement with wrangler d1 execute.
//
// Usage: node scripts/hash_password.mjs "a real password"

const ITERATIONS = 100_000;

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function main() {
  const password = process.argv[2];
  if (!password) {
    console.error('Usage: node scripts/hash_password.mjs "a real password"');
    process.exit(1);
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const hash = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" }, keyMaterial, 256);

  console.log(`pbkdf2$${ITERATIONS}$${toHex(salt)}$${toHex(hash)}`);
}

main();
