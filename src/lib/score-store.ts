import type { Outcome } from "./game";

/** One finished 10-chase round, as saved on this device. */
export interface RoundRecord {
  id: string;
  playedAt: string; // ISO timestamp
  you: number;
  model: number;
  ties: number;
  outcomes: Outcome[];
  youAvgError: number;
  modelAvgError: number;
  scenarioIds: string[];
}

/**
 * Everything the game saves goes through this interface; the UI never touches storage directly.
 *
 * Methods are async so a server-backed store can replace the localStorage one without
 * changing the game. A shared-leaderboard store would need:
 *  - a player identity: a chosen display name (validated, profanity-filtered) plus an
 *    anonymous device token so names can't be claimed by anyone;
 *  - round submission: POST the round's scenario ids and guesses, and let the server
 *    recompute the score from its own copy of the model and outcomes (never trust a
 *    client-sent score);
 *  - anti-spam: rate limits per token/IP, a server-issued round id that can only be
 *    submitted once and within a time window, and basic bot checks on submission;
 *  - reads: a paginated leaderboard (best, rounds, beat-model %, streak) plus this
 *    player's own history, cached at the edge.
 */
export interface ScoreStore {
  saveRound(round: RoundRecord): Promise<void>;
  /** Oldest first. */
  getHistory(): Promise<RoundRecord[]>;
  /** Highest round score (out of 10), or null before the first round. */
  getBest(): Promise<number | null>;
  /** How many of the most recent rounds in a row the player beat the model in. */
  getStreak(): Promise<number>;
}

export const STORAGE_KEY = "ipl-game:v1";
const MAX_ROUNDS = 200;

interface Persisted {
  version: 1;
  rounds: RoundRecord[];
}

export function bestOf(rounds: RoundRecord[]): number | null {
  return rounds.length ? Math.max(...rounds.map((r) => r.you)) : null;
}

export function streakOf(rounds: RoundRecord[]): number {
  let streak = 0;
  for (let i = rounds.length - 1; i >= 0 && rounds[i].you > rounds[i].model; i--) streak++;
  return streak;
}

function isRound(r: unknown): r is RoundRecord {
  if (!r || typeof r !== "object") return false;
  const o = r as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.playedAt === "string" &&
    typeof o.you === "number" &&
    typeof o.model === "number" &&
    Array.isArray(o.outcomes)
  );
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * localStorage-backed store. Safe to construct on the server: storage is only
 * resolved when a method runs, and every method is a no-op without `window`.
 */
export function createLocalStore(getStorage: () => StorageLike | null = defaultStorage): ScoreStore {
  function read(): RoundRecord[] {
    const storage = getStorage();
    if (!storage) return [];
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Partial<Persisted>;
      if (parsed?.version !== 1 || !Array.isArray(parsed.rounds)) throw new Error("bad shape");
      return parsed.rounds.filter(isRound);
    } catch {
      // Corrupt or foreign data: start fresh rather than break the game.
      try {
        storage.removeItem(STORAGE_KEY);
      } catch {
        /* storage unavailable */
      }
      return [];
    }
  }

  function write(rounds: RoundRecord[]) {
    const storage = getStorage();
    if (!storage) return;
    const data: Persisted = { version: 1, rounds: rounds.slice(-MAX_ROUNDS) };
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* quota or private mode: keep playing without saving */
    }
  }

  return {
    async saveRound(round) {
      write([...read(), round]);
    },
    async getHistory() {
      return read();
    },
    async getBest() {
      return bestOf(read());
    },
    async getStreak() {
      return streakOf(read());
    },
  };
}

function defaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
