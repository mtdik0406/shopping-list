/** UTF-8 の SHA-256 を大文字の16進で返す。Security Rules の `hashing.sha256(value).toHexString()` と同じ値。 */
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
