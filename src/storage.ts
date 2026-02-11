import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { UserConfig } from "./types.js";

/** Simple JSON file storage for user configs */
export class Storage {
  private filePath: string;
  private dataDir: string;
  private users: Map<number, UserConfig> = new Map();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.filePath = join(dataDir, "config.json");
  }

  /** Load configs from disk (also ensures data directory exists) */
  async load(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true }).catch(() => {});
    try {
      const raw = await readFile(this.filePath, "utf-8");
      const entries: UserConfig[] = JSON.parse(raw);
      this.users.clear();
      for (const entry of entries) {
        this.users.set(entry.userId, entry);
      }
      console.log(`[storage] Loaded ${this.users.size} user config(s)`);
    } catch {
      // File doesn't exist yet -- start fresh
      console.log("[storage] No existing config found, starting fresh");
    }
  }

  /** Save all configs to disk */
  async save(): Promise<void> {
    const entries = Array.from(this.users.values());
    await writeFile(this.filePath, JSON.stringify(entries, null, 2), "utf-8");
  }

  /** Get a user config by Telegram user ID */
  get(userId: number): UserConfig | undefined {
    return this.users.get(userId);
  }

  /** Set (create or update) a user config */
  async set(config: UserConfig): Promise<void> {
    this.users.set(config.userId, config);
    await this.save();
  }

  /** Update specific fields of a user config */
  async update(
    userId: number,
    patch: Partial<UserConfig>,
  ): Promise<UserConfig | undefined> {
    const existing = this.users.get(userId);
    if (!existing) return undefined;
    const updated = { ...existing, ...patch };
    this.users.set(userId, updated);
    await this.save();
    return updated;
  }

  /** Delete a user config */
  async delete(userId: number): Promise<void> {
    this.users.delete(userId);
    await this.save();
  }

  /** Get all users that have monitoring enabled */
  getMonitoredUsers(): UserConfig[] {
    return Array.from(this.users.values()).filter((u) => u.monitoringEnabled);
  }

  /** Get all stored user configs */
  getAll(): UserConfig[] {
    return Array.from(this.users.values());
  }
}
