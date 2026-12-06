export interface ClientOptions {
  uid: string;
  projectId: string;
  host: string;
  port: number;
  persistent: boolean;
}

export type Write =
  | { type: "update"; path: string; data: Record<string, unknown> }
  | { type: "delete"; path: string };

/** 試作の操作記録（outbox）。SDK とは別に、利用者の操作と、その結果を端末に残す。 */
export interface OperationRecord {
  opId: string;
  groupId: string;
  listId: string;
  itemId: string;
  purchased: boolean;
  /**
   * rejected：この起動の間に、サーバーが拒否した。
   * not-applied：前の起動で送った操作で、今のサーバーに反映されておらず、リストが終了・削除されている。
   * unknown：前の起動で送った操作で、反映されたかを確かめられない。
   */
  state: "pending" | "confirmed" | "rejected" | "not-applied" | "unknown";
  reason: "list-closed" | "list-deleted" | "no-access" | null;
}

export type Operation =
  | { name: "createStore"; groupId: string; storeName: string }
  | { name: "createList"; groupId: string; storeId: string; listName: string }
  | {
      name: "addItem";
      groupId: string;
      listId: string;
      item: { name: string; quantity: number; assigneeUid: string };
    }
  | { name: "closeList"; groupId: string; listId: string }
  | { name: "deleteList"; groupId: string; listId: string };

export type ClientEvent =
  | {
      kind: "snapshot";
      path: string;
      exists: boolean;
      data: Record<string, unknown> | null;
      hasPendingWrites: boolean;
      fromCache: boolean;
    }
  | { kind: "listen-error"; path: string; code: string }
  | {
      kind: "settled";
      label: string;
      ok: boolean;
      value: unknown;
      code: string | null;
    }
  | { kind: "pending-writes-settled"; ok: boolean; code: string | null }
  | { kind: "reconciled"; records: OperationRecord[] };

interface Client {
  start(options: ClientOptions): Promise<void>;
  watch(path: string): void;
  commit(label: string, writes: Write[]): void;
  run(label: string, operation: Operation): void;
  check(
    groupId: string,
    listId: string,
    itemId: string,
    purchased: boolean,
  ): void;
  reconcile(): void;
  waitForPendingWrites(): void;
  records(): OperationRecord[];
  events(): ClientEvent[];
}

declare global {
  interface Window {
    client: Client;
  }
}
