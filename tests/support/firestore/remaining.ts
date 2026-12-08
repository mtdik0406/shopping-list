import { demoProjectId } from "../env";

// 削除の取り残しは、削除の手順が知っているコレクションの名前に頼らずに探す。
// Web SDK にはサブコレクションの一覧がないので、Emulator の REST API を管理者として呼ぶ（Rules を通らない）。
// 親の文書がないサブコレクション（showMissing）も見つける。

function base(): string {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST がない");
  return `http://${host}/v1/projects/${demoProjectId()}/databases/(default)/documents`;
}

async function owner(url: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: "Bearer owner",
      "Content-Type": "application/json",
    },
  });
  if (!response.ok) throw new Error(`${url}: ${response.status.toString()}`);
  return response.json();
}

async function collectionIds(documentPath: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const body = (await owner(`${base()}/${documentPath}:listCollectionIds`, {
      method: "POST",
      body: JSON.stringify(pageToken ? { pageToken } : {}),
    })) as { collectionIds?: string[]; nextPageToken?: string };
    ids.push(...(body.collectionIds ?? []));
    pageToken = body.nextPageToken;
  } while (pageToken);
  return ids;
}

async function documentNames(collectionPath: string): Promise<string[]> {
  const names: string[] = [];
  let pageToken: string | undefined;
  do {
    const token = pageToken
      ? `&pageToken=${encodeURIComponent(pageToken)}`
      : "";
    const body = (await owner(
      `${base()}/${collectionPath}?showMissing=true&pageSize=1000${token}`,
    )) as { documents?: { name: string }[]; nextPageToken?: string };
    names.push(
      ...(body.documents ?? []).map((d) =>
        d.name.slice(d.name.indexOf("/documents/") + "/documents/".length),
      ),
    );
    pageToken = body.nextPageToken;
  } while (pageToken);
  return names;
}

/** 文書（あれば）と、その下のすべての文書のパス。親のないサブコレクションの文書も含む。 */
export async function remainingUnder(documentPath: string): Promise<string[]> {
  const found: string[] = [];
  const self = (
    await documentNames(documentPath.slice(0, documentPath.lastIndexOf("/")))
  ).filter((name) => name === documentPath);
  found.push(...self);
  const walk = async (path: string) => {
    for (const id of await collectionIds(path)) {
      for (const name of await documentNames(`${path}/${id}`)) {
        found.push(name);
        await walk(name);
      }
    }
  };
  await walk(documentPath);
  return found;
}
