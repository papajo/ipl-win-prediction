import { describe, expect, it } from "vitest";
import { createLocalStore, STORAGE_KEY, type RoundRecord } from "./score-store";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

let n = 0;
function round(you: number, model: number): RoundRecord {
  n++;
  return {
    id: `r${n}`,
    playedAt: new Date(2026, 0, n).toISOString(),
    you,
    model,
    ties: 10 - you - model,
    outcomes: [],
    youAvgError: 40,
    modelAvgError: 38,
    scenarioIds: [],
  };
}

describe("localStorage ScoreStore", () => {
  it("saves rounds under the versioned key", async () => {
    const storage = memoryStorage();
    const store = createLocalStore(() => storage);
    await store.saveRound(round(6, 3));
    const history = await store.getHistory();
    expect(history).toHaveLength(1);
    expect(history[0].you).toBe(6);
    expect(JSON.parse(storage.map.get(STORAGE_KEY)!).version).toBe(1);
  });

  it("tracks best and streak", async () => {
    const storage = memoryStorage();
    const store = createLocalStore(() => storage);
    expect(await store.getBest()).toBeNull();
    expect(await store.getStreak()).toBe(0);
    await store.saveRound(round(7, 2)); // beat
    await store.saveRound(round(3, 5)); // lost: streak resets
    await store.saveRound(round(5, 4)); // beat
    await store.saveRound(round(4, 4)); // level: not a beat
    expect(await store.getStreak()).toBe(0);
    await store.saveRound(round(6, 3));
    await store.saveRound(round(5, 2));
    expect(await store.getStreak()).toBe(2);
    expect(await store.getBest()).toBe(7);
  });

  it("survives a reload (a new store over the same storage)", async () => {
    const storage = memoryStorage();
    await createLocalStore(() => storage).saveRound(round(8, 1));
    expect(await createLocalStore(() => storage).getBest()).toBe(8);
  });

  it("recovers from corrupt data", async () => {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, "{not json");
    const store = createLocalStore(() => storage);
    expect(await store.getHistory()).toEqual([]);
    await store.saveRound(round(5, 5));
    expect(await store.getHistory()).toHaveLength(1);

    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, rounds: [{ junk: true }, round(4, 2)] }));
    expect(await store.getHistory()).toHaveLength(1);

    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 99, rounds: "nope" }));
    expect(await store.getHistory()).toEqual([]);
  });

  it("is a safe no-op without storage (server render)", async () => {
    const store = createLocalStore(() => null);
    await store.saveRound(round(5, 1));
    expect(await store.getHistory()).toEqual([]);
    expect(await store.getBest()).toBeNull();
  });
});
