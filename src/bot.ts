import { Bot } from "grammy";
import { validateKey, getBalance, XaiApiError } from "./api.js";
import type { Storage } from "./storage.js";
import type { AppConfig, UserConfig } from "./types.js";
import { fmt, maskKey } from "./utils.js";

/** Check if a user is allowed to use the bot */
function isAllowed(userId: number, config: AppConfig): boolean {
  if (config.allowedUsers.length === 0) return true;
  return config.allowedUsers.includes(userId);
}

/** Set up all bot command handlers */
export function registerHandlers(
  bot: Bot,
  storage: Storage,
  appConfig: AppConfig,
): void {
  // Middleware: check if user is allowed
  bot.use(async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId || !isAllowed(userId, appConfig)) {
      await ctx.reply("⛔ You are not authorized to use this bot.");
      return;
    }
    await next();
  });

  // /start -- Welcome message
  bot.command("start", async (ctx) => {
    const userId = ctx.from!.id;
    const existing = storage.get(userId);

    if (existing) {
      await ctx.reply(
        `Welcome back! Your key is configured for team "${existing.teamName}".\n\n` +
          `Use /balance to check your balance.\n` +
          `Use /help to see all commands.`,
      );
      return;
    }

    await ctx.reply(
      `👋 Welcome! I'll help you monitor your x.ai balance.\n\n` +
        `To get started, send me your x.ai Management Key.\n` +
        `Get it at: console.x.ai → Settings → Management Keys\n\n` +
        `Just paste the key as a message — I'll delete it immediately for security.\n\n` +
        `Or use /setkey to set it up later.`,
    );
  });

  // /setkey -- Prompt user to send their key
  bot.command("setkey", async (ctx) => {
    await ctx.reply(
      `Send me your x.ai Management Key as a message.\n` +
        `Get it at: console.x.ai → Settings → Management Keys\n\n` +
        `I'll delete your message immediately for security. 🔒`,
    );
  });

  // /balance -- Check current balance
  bot.command("balance", async (ctx) => {
    const userId = ctx.from!.id;
    const user = storage.get(userId);

    if (!user) {
      await ctx.reply("You haven't set up your key yet. Use /start to begin.");
      return;
    }

    try {
      const { balance } = await getBalance(user.managementKey, user.teamId);
      await storage.update(userId, {
        lastBalance: balance,
        lastCheckAt: new Date().toISOString(),
      });

      const status = balance <= 0 ? "🔴" : balance < 10 ? "🟡" : "🟢";
      await ctx.reply(
        `${status} <b>Balance:</b> ${fmt(balance)}\n` +
          `Team: ${user.teamName}`,
        { parse_mode: "HTML" },
      );
    } catch (err) {
      const msg =
        err instanceof XaiApiError ? err.message : "Unknown error occurred";
      await ctx.reply(`❌ Failed to check balance: ${msg}`);
    }
  });

  // /monitor <amount> -- Enable automatic monitoring
  bot.command("monitor", async (ctx) => {
    const userId = ctx.from!.id;
    const user = storage.get(userId);

    if (!user) {
      await ctx.reply("You haven't set up your key yet. Use /start to begin.");
      return;
    }

    const arg = ctx.match?.trim();
    if (!arg) {
      await ctx.reply(
        `Usage: <code>/monitor 10</code> — alert when balance drops below $10\n\n` +
          `Current setting: ${user.threshold !== null ? fmt(user.threshold) : "not set"}`,
        { parse_mode: "HTML" },
      );
      return;
    }

    const threshold = parseFloat(arg);
    if (isNaN(threshold) || threshold < 0) {
      await ctx.reply("Please provide a valid positive number. Example: /monitor 10");
      return;
    }

    await storage.update(userId, {
      threshold,
      monitoringEnabled: true,
      lastAlertAt: null,
      lastAlertBalance: null,
    });

    await ctx.reply(
      `✅ Monitoring enabled!\n\n` +
        `Threshold: ${fmt(threshold)}\n` +
        `Check interval: every ${user.intervalMinutes} min\n\n` +
        `I'll alert you when your balance drops below ${fmt(threshold)}.`,
    );
  });

  // /interval <minutes> -- Change check interval
  bot.command("interval", async (ctx) => {
    const userId = ctx.from!.id;
    const user = storage.get(userId);

    if (!user) {
      await ctx.reply("You haven't set up your key yet. Use /start to begin.");
      return;
    }

    const arg = ctx.match?.trim();
    if (!arg) {
      await ctx.reply(
        `Current interval: every ${user.intervalMinutes} minutes.\n\n` +
          `Usage: <code>/interval 30</code> — check every 30 minutes (min: 5)`,
        { parse_mode: "HTML" },
      );
      return;
    }

    const minutes = parseInt(arg, 10);
    if (isNaN(minutes) || minutes < 5) {
      await ctx.reply("Minimum interval is 5 minutes. Example: /interval 30");
      return;
    }

    await storage.update(userId, { intervalMinutes: minutes });
    await ctx.reply(`✅ Check interval updated to every ${minutes} minutes.`);
  });

  // /stop -- Stop automatic monitoring
  bot.command("stop", async (ctx) => {
    const userId = ctx.from!.id;
    const user = storage.get(userId);

    if (!user) {
      await ctx.reply("You haven't set up your key yet. Use /start to begin.");
      return;
    }

    if (!user.monitoringEnabled) {
      await ctx.reply("Monitoring is already stopped.");
      return;
    }

    await storage.update(userId, { monitoringEnabled: false });
    await ctx.reply("⏹ Monitoring stopped. Use /monitor to re-enable.");
  });

  // /status -- Show current config
  bot.command("status", async (ctx) => {
    const userId = ctx.from!.id;
    const user = storage.get(userId);

    if (!user) {
      await ctx.reply("You haven't set up your key yet. Use /start to begin.");
      return;
    }

    const monitoring = user.monitoringEnabled ? "✅ Active" : "⏹ Stopped";
    const threshold =
      user.threshold !== null ? fmt(user.threshold) : "not set";
    const lastCheck = user.lastCheckAt
      ? new Date(user.lastCheckAt).toLocaleString("en-US", {
          timeZone: "UTC",
          dateStyle: "short",
          timeStyle: "short",
        }) + " UTC"
      : "never";
    const lastBalance =
      user.lastBalance !== null ? fmt(user.lastBalance) : "unknown";

    await ctx.reply(
      `<b>Status</b>\n\n` +
        `Key: <code>${maskKey(user.managementKey)}</code>\n` +
        `Team: ${user.teamName} (${user.teamId})\n` +
        `Last balance: ${lastBalance}\n` +
        `Last check: ${lastCheck}\n\n` +
        `<b>Monitoring:</b> ${monitoring}\n` +
        `Threshold: ${threshold}\n` +
        `Interval: every ${user.intervalMinutes} min`,
      { parse_mode: "HTML" },
    );
  });

  // /help -- List commands
  bot.command("help", async (ctx) => {
    await ctx.reply(
      `<b>Available commands:</b>\n\n` +
        `/balance — Check your current balance\n` +
        `/monitor &lt;amount&gt; — Alert when balance &lt; amount\n` +
        `/interval &lt;minutes&gt; — Set check interval (default: 60)\n` +
        `/stop — Stop automatic monitoring\n` +
        `/status — Show current settings\n` +
        `/setkey — Change your management key\n` +
        `/forget — Delete all your data from this bot\n` +
        `/help — Show this message`,
      { parse_mode: "HTML" },
    );
  });

  // /forget -- Delete all user data
  bot.command("forget", async (ctx) => {
    const userId = ctx.from!.id;
    const user = storage.get(userId);

    if (!user) {
      await ctx.reply("No data found for your account.");
      return;
    }

    await storage.delete(userId);
    await ctx.reply(
      "🗑 All your data has been deleted (key, settings, monitoring config).\n" +
        "Use /start to set up again.",
    );
  });

  // Handle plain text messages -- might be an API key
  bot.on("message:text", async (ctx) => {
    const userId = ctx.from!.id;
    const text = ctx.message.text.trim();

    // Ignore messages that look like commands
    if (text.startsWith("/")) return;

    // Try to detect if this is a management key (heuristic: long alphanumeric string)
    const looksLikeKey = text.length >= 20 && !text.includes(" ");

    if (!looksLikeKey) {
      await ctx.reply(
        "I'm not sure what you mean. Use /help to see available commands.",
      );
      return;
    }

    // Delete the message containing the key for security
    try {
      await ctx.api.deleteMessage(ctx.chat.id, ctx.message.message_id);
    } catch {
      // Bot might not have delete permissions -- that's ok
    }

    await ctx.reply("🔑 Validating your management key...");

    try {
      const { teamId, teamName, hasBillingRead } = await validateKey(text);

      // Warn if key doesn't have the BillingRead scope
      if (!hasBillingRead) {
        await ctx.reply(
          `⚠️ This key does not have the <b>BillingRead</b> scope.\n` +
            `It may have broader permissions than needed.\n` +
            `For safety, create a key with only the BillingRead permission at console.x.ai → Settings → Management Keys.`,
          { parse_mode: "HTML" },
        );
      }

      // Get initial balance
      const { balance } = await getBalance(text, teamId);

      const existing = storage.get(userId);
      const config: UserConfig = {
        userId,
        managementKey: text,
        teamId,
        teamName,
        threshold: existing?.threshold ?? null,
        intervalMinutes: existing?.intervalMinutes ?? 60,
        monitoringEnabled: existing?.monitoringEnabled ?? false,
        lastCheckAt: new Date().toISOString(),
        lastBalance: balance,
        lastAlertAt: null,
        lastAlertBalance: null,
      };

      await storage.set(config);

      const balanceIcon = balance <= 0 ? "🔴" : balance < 10 ? "🟡" : "🟢";
      await ctx.reply(
        `✅ Key validated!\n\n` +
          `Team: <b>${teamName}</b>\n` +
          `${balanceIcon} Balance: <b>${fmt(balance)}</b>\n\n` +
          `Use /balance to check anytime.\n` +
          `Use <code>/monitor 10</code> to get alerts when balance drops below $10.`,
        { parse_mode: "HTML" },
      );
    } catch (err) {
      const msg =
        err instanceof XaiApiError
          ? err.message
          : "Could not validate the key. Please check it and try again.";
      await ctx.reply(`❌ ${msg}`);
    }
  });
}
