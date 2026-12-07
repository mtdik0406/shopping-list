const AUTO_ID_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** SDK の自動 ID と同じ形（英数字20文字）。Rules を外して置く文書の ID に使う。 */
export function randomAutoId(): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(20)),
    (n) => AUTO_ID_CHARS[n % AUTO_ID_CHARS.length],
  ).join("");
}

export function userPath(uid: string): string {
  return `users/${uid}`;
}

export function allowedCreatorPath(uid: string): string {
  return `allowedCreators/${uid}`;
}

export function paths(groupId: string) {
  const group = `groups/${groupId}`;
  const list = (listId: string) => `${group}/lists/${listId}`;
  return {
    group,
    members: `${group}/members`,
    member: (uid: string) => `${group}/members/${uid}`,
    invitations: `${group}/invitations`,
    invitation: (id: string) => `${group}/invitations/${id}`,
    stores: `${group}/stores`,
    store: (id: string) => `${group}/stores/${id}`,
    storeNames: `${group}/storeNames`,
    storeName: (key: string) => `${group}/storeNames/${key}`,
    staples: `${group}/staples`,
    staple: (id: string) => `${group}/staples/${id}`,
    lists: `${group}/lists`,
    list,
    items: (listId: string) => `${list(listId)}/items`,
    item: (listId: string, id: string) => `${list(listId)}/items/${id}`,
    ops: (listId: string) => `${list(listId)}/ops`,
    op: (listId: string, id: string) => `${list(listId)}/ops/${id}`,
  };
}
