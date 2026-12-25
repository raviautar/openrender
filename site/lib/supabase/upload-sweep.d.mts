export type Swept = { folders: number; removed: number };
export function openSweep(opts?: { url?: string; key?: string; bucket?: string; fetch?: typeof fetch; every?: number; batch?: number; mark?: string | null }): {
  run(now?: number): Promise<Swept>;
  soon(): void;
  all(until: number, now?: number): Promise<Swept>;
};
