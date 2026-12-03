interface StringEntry {
  value: string;
  expiresAt?: number;
}

interface SortedSet {
  members: Map<string, number>;
  expiresAt?: number;
}

interface MemoryMulti {
  del(...keys: string[]): MemoryMulti;
  zadd(key: string, ...scoreMembers: Array<string | number>): MemoryMulti;
  set(key: string, value: string, mode: 'EX', ttl: number): MemoryMulti;
  expire(key: string, ttl: number): MemoryMulti;
  exec(): Promise<Array<[Error | null, string]> | null>;
}

/** Minimal Redis stand-in whose ZRANGEBYSCORE honors inclusive score bounds. */
export class MemoryRedis {
  failExec = false;
  execError: Error | null = null;
  private readonly strings = new Map<string, StringEntry>();
  private readonly sets = new Map<string, SortedSet>();

  async ping(): Promise<string> {
    return 'PONG';
  }

  async get(key: string): Promise<string | null> {
    const entry = this.strings.get(key);
    if (!entry || expired(entry.expiresAt)) {
      this.strings.delete(key);
      return null;
    }
    return entry.value;
  }

  async zrangebyscore(key: string, min: string | number, max: string | number): Promise<string[]> {
    const set = this.sets.get(key);
    if (!set || expired(set.expiresAt)) {
      this.sets.delete(key);
      return [];
    }
    const minScore = min === '-inf' ? Number.NEGATIVE_INFINITY : Number(min);
    const maxScore = max === '+inf' ? Number.POSITIVE_INFINITY : Number(max);
    return [...set.members.entries()]
      .filter(([, score]) => score >= minScore && score <= maxScore)
      .sort((left, right) => left[1] - right[1] || left[0].localeCompare(right[0]))
      .map(([member]) => member);
  }

  seed(key: string, score: number, member: string): void {
    const set = this.sets.get(key) ?? { members: new Map<string, number>() };
    set.members.set(member, score);
    this.sets.set(key, set);
  }

  seedString(key: string, value: string): void {
    this.strings.set(key, { value });
  }

  multi(): MemoryMulti {
    const ops: Array<() => void> = [];
    const api: MemoryMulti = {
      del: (...keys) => {
        ops.push(() => {
          for (const key of keys) {
            this.strings.delete(key);
            this.sets.delete(key);
          }
        });
        return api;
      },
      zadd: (key, ...scoreMembers) => {
        ops.push(() => {
          const set = this.sets.get(key) ?? { members: new Map<string, number>() };
          for (let index = 0; index < scoreMembers.length; index += 2) {
            const score = scoreMembers[index];
            const member = scoreMembers[index + 1];
            if (typeof score !== 'number' || typeof member !== 'string') {
              throw new Error('Invalid ZADD arguments');
            }
            set.members.set(member, score);
          }
          this.sets.set(key, set);
        });
        return api;
      },
      set: (key, value, _mode, ttl) => {
        ops.push(() => {
          this.strings.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
        });
        return api;
      },
      expire: (key, ttl) => {
        ops.push(() => {
          const expiresAt = Date.now() + ttl * 1000;
          const set = this.sets.get(key);
          if (set) {
            set.expiresAt = expiresAt;
          }
          const entry = this.strings.get(key);
          if (entry) {
            entry.expiresAt = expiresAt;
          }
        });
        return api;
      },
      exec: async () => {
        if (this.failExec) {
          return null;
        }
        if (this.execError) {
          return [[this.execError, 'ERR']];
        }
        for (const op of ops) {
          op();
        }
        return ops.map(() => [null, 'OK']);
      },
    };
    return api;
  }
}

function expired(expiresAt: number | undefined): boolean {
  return expiresAt !== undefined && expiresAt <= Date.now();
}
