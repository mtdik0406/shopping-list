/** Rules の `hashing.sha256(...).toHexString()` と同じ大文字の16進。ブラウザの端末でも使うので Web Crypto で計算する。 */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase();
}
