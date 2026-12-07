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
  const body = (await owner(`${base()}/${documentPath}:listCollectionIds`, {
    method: "POST",
    body: "{}",
  })) as { collectionIds?: string[] };
  return body.collectionIds ?? [];
}

async function documentNames(collectionPath: string): Promise<string[]> {
  const body = (await owner(
    `${base()}/${collectionPath}?showMissing=true&pageSize=1000`,
  )) as { documents?: { name: string }[] };
  return (body.documents ?? []).map((d) =>
    d.name.slice(d.name.indexOf("/documents/") + "/documents/".length),
  );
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
