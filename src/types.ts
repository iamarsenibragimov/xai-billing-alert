/** Stored config for a single Telegram user */
export interface UserConfig {
  /** Telegram user ID */
  userId: number;
  /** x.ai management API key (encrypted would be ideal, stored plain for simplicity) */
  managementKey: string;
  /** x.ai team ID */
  teamId: string;
  /** x.ai team name (display only) */
  teamName: string;
  /** Balance threshold in USD -- alert when balance drops below this */
  threshold: number | null;
  /** Check interval in minutes (default: 60) */
  intervalMinutes: number;
  /** Whether automatic monitoring is active */
  monitoringEnabled: boolean;
  /** ISO timestamp of last balance check */
  lastCheckAt: string | null;
  /** Last known balance in USD */
  lastBalance: number | null;
  /** ISO timestamp of last alert sent (for cooldown) */
  lastAlertAt: string | null;
  /** The balance level that triggered the last alert (to avoid repeating) */
  lastAlertBalance: number | null;
}

/** Response from x.ai management key validation */
export interface KeyValidationResponse {
  teamId: string;
  teamName: string;
  /** Whether the key has BillingRead ACL */
  hasBillingRead: boolean;
  /** Raw ACL list from the key */
  acls: string[];
}

/** Balance info returned from x.ai API */
export interface BalanceInfo {
  /** Remaining prepaid credits in USD */
  balance: number;
}

/** App-level config from environment variables */
export interface AppConfig {
  /** Telegram bot token */
  botToken: string;
  /** Allowed Telegram user IDs (empty = allow all) */
  allowedUsers: number[];
  /** Directory to store persistent data */
  dataDir: string;
}
