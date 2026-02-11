#!/usr/bin/env node
import { loadEnv } from "./env.js";
loadEnv();

import { Bot } from "grammy";
import { registerHandlers } from "./bot.js";
import { Monitor } from "./monitor.js";
import { Storage } from "./storage.js";
import type { AppConfig } from "./types.js";

/** Read app config from environment variables */
function loadAppConfig(): AppConfig {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    console.error("Error: TELEGRAM_BOT_TOKEN environment variable is required.");
    console.error("Get a token from @BotFather on Telegram.");
    process.exit(1);
  }

  const allowedUsersRaw = process.env.ALLOWED_USERS ?? "";
  const allowedUsers = allowedUsersRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => !isNaN(n));

  const dataDir = process.env.DATA_DIR ?? "./data";

  return { botToken, allowedUsers, dataDir };
}

async function main(): Promise<void> {
  console.log("xai-billing-alert starting...");

  const appConfig = loadAppConfig();
  const storage = new Storage(appConfig.dataDir);
  await storage.load();

  const bot = new Bot(appConfig.botToken);

  // Catch unhandled errors so the bot doesn't crash
  bot.catch((err) => {
    console.error("[bot] Unhandled error:", err.message ?? err);
  });

  // Register all command handlers
  registerHandlers(bot, storage, appConfig);

  // Set bot commands menu in Telegram
  await bot.api.setMyCommands([
    { command: "balance", description: "Check your current x.ai balance" },
    { command: "monitor", description: "Set balance alert threshold" },
    { command: "interval", description: "Set check interval in minutes" },
    { command: "stop", description: "Stop automatic monitoring" },
    { command: "status", description: "Show current settings" },
    { command: "setkey", description: "Set or change your management key" },
    { command: "forget", description: "Delete all your data" },
    { command: "help", description: "Show available commands" },
  ]);

  // Start background monitor
  const monitor = new Monitor(bot, storage);
  monitor.start();

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.log(`\n[${signal}] Shutting down...`);
    monitor.stop();
    bot.stop();
    await storage.save();
    console.log("Goodbye!");
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  // Start the bot (long polling)
  console.log("Bot is running! Send /start in Telegram to begin.");
  bot.start({
    onStart: () => console.log("Connected to Telegram API"),
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
