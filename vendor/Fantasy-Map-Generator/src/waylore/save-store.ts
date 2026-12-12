import type { Save } from "./simulation-session";

export async function storyHash(terrainHash: string, story?: string) {
  if (!story?.trim()) return terrainHash;
  const key = new TextEncoder().encode(JSON.stringify([terrainHash, story.trim()]));
  const digest = await crypto.subtle.digest("SHA-256", key);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

export async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("waylore-simulation", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("worlds");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? Error("Could not open world storage."));
    request.onblocked = () => reject(Error("World storage upgrade is blocked by another tab."));
  });
}

export async function writeSave(save: Save, expected?: string): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("worlds", "readwrite");
      const store = transaction.objectStore("worlds");
      const request = store.get(save.worldHash);
      let conflict = false;
      request.onsuccess = () => {
        const current = request.result as Save | undefined;
        if (current?.receipts?.at(-1)?.hash !== expected) {
          conflict = true;
          transaction.abort();
          return;
        }
        store.put(save, save.worldHash);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () =>
        reject(
          conflict
            ? Error("Another tab saved this world. Reload before advancing further.")
            : (transaction.error ?? Error("World save aborted."))
        );
    });
  } finally {
    db.close();
  }
}
