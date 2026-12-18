// SHA-256 of a trip file's raw body, used as its dedup key (Section 9.1:
// "Return 200 {checksum} (SHA-256 of body)").

export async function sha256Hex(data: string): Promise<string> {
  const bytes = new TextEncoder().encode(data);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
