import type { Bot } from "grammy";
import { getBalance, XaiApiError } from "./api.js";
import type { Storage } from "./storage.js";
import type { UserConfig } from "./types.js";
import { fmt } from "./utils.js";

/** How long to suppress repeated alerts for the same threshold level (6 hours) */
const ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

/**
 * Check whether enough time has passed since the last alert
 * and whether the balance situation has changed.
 */
function shouldAlert(user: UserConfig, currentBalance: number): boolean {
  // No threshold configured -- nothing to alert about
  if (user.threshold === null) return false;

  // Balance is above threshold -- no alert needed
  if (currentBalance >= user.threshold) return false;

  // No previous alert -- should alert
  if (!user.lastAlertAt) return true;

  const timeSinceAlert =
    Date.now() - new Date(user.lastAlertAt).getTime();

  // If balance dropped significantly since last alert, alert again
  if (
    user.lastAlertBalance !== null &&
    currentBalance < user.lastAlertBalance * 0.5
  ) {
    return true;
  }

  // If balance hit zero and last alert was for non-zero, alert immediately
  if (currentBalance <= 0 && (user.lastAlertBalance ?? 1) > 0) {
    return true;
  }

  // Otherwise respect the cooldown
  return timeSinceAlert >= ALERT_COOLDOWN_MS;
}

/** Run a single balance check for one user */
async function checkUser(
  user: UserConfig,
  bot: Bot,
  storage: Storage,
): Promise<void> {
  try {
    const { balance } = await getBalance(user.managementKey, user.teamId);

    await storage.update(user.userId, {
      lastBalance: balance,
      lastCheckAt: new Date().toISOString(),
    });

    if (shouldAlert(user, balance)) {
      const icon = balance <= 0 ? "🔴" : "🟡";
      const urgency =
        balance <= 0
          ? "CRITICAL: Your balance is $0.00! API requests will be rejected."
          : `Your balance (${fmt(balance)}) is below your threshold (${fmt(user.threshold!)}).`;

      await bot.api.sendMessage(
        user.userId,
        `${icon} <b>x.ai Balance Alert</b>\n\n` +
          `${urgency}\n\n` +
          `Team: ${user.teamName}\n` +
          `Top up at: console.x.ai`,
        { parse_mode: "HTML" },
      );

      await storage.update(user.userId, {
        lastAlertAt: new Date().toISOString(),
        lastAlertBalance: balance,
      });

      console.log(
        `[monitor] Alert sent to user ${user.userId}: balance=${balance}`,
      );
    }
  } catch (err) {
    const msg =
      err instanceof XaiApiError ? err.message : String(err);
    console.error(
      `[monitor] Error checking user ${user.userId}: ${msg}`,
    );

    // If the key is invalid (401/403), notify the user once
    if (err instanceof XaiApiError && (err.status === 401 || err.status === 403)) {
      try {
        await bot.api.sendMessage(
          user.userId,
          `⚠️ Your x.ai management key appears to be invalid or expired.\n` +
            `Monitoring has been paused. Use /setkey to set a new key.`,
        );
        await storage.update(user.userId, { monitoringEnabled: false });
      } catch {
        // Can't reach user -- skip
      }
    }
  }
}

/**
 * Background monitor that periodically checks balances
 * for all users with monitoring enabled.
 */
export class Monitor {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  /** Check every minute which users need a balance check */
  private readonly tickIntervalMs = 60 * 1000;

  constructor(
    private bot: Bot,
    private storage: Storage,
  ) {}

  /** Start the background monitoring loop */
  start(): void {
    if (this.intervalId) return;

    console.log("[monitor] Starting background monitor");
    this.intervalId = setInterval(() => this.tick(), this.tickIntervalMs);

    // Run first tick after a short delay to let the bot fully initialize
    setTimeout(() => this.tick(), 5000);
  }

  /** Stop the monitoring loop */
  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      console.log("[monitor] Stopped background monitor");
    }
  }

  /**
   * Called every minute. Checks which users are due for a balance check
   * based on their configured interval.
   */
  private async tick(): Promise<void> {
    const users = this.storage.getMonitoredUsers();
    if (users.length === 0) return;

    const now = Date.now();

    for (const user of users) {
      const lastCheck = user.lastCheckAt
        ? new Date(user.lastCheckAt).getTime()
        : 0;
      const intervalMs = user.intervalMinutes * 60 * 1000;

      // Check if it's time for this user
      if (now - lastCheck >= intervalMs) {
        await checkUser(user, this.bot, this.storage);
      }
    }
  }
}
