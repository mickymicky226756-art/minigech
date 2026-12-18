import 'dotenv/config';

const missing = ['BOT_TOKEN', 'DATABASE_URL', 'WEBAPP_URL', 'ADMIN_IDS'].filter((k) => !process.env[k]?.trim());
if (missing.length) {
  console.error(`Fill these in your .env file first: ${missing.join(', ')}`);
  process.exit(1);
}
if (!process.env.WEBAPP_URL.startsWith('https://')) {
  console.error('WEBAPP_URL must start with https:// (Telegram requires it)');
  process.exit(1);
}

const { migrate } = await import('./db.js');
const { createApp } = await import('./app.js');
const { createBot, runBot } = await import('./bot.js');
const { releaseExpired } = await import('./service.js');

await migrate();
console.log('Database is ready');

const port = Number(process.env.PORT || 3000);
createApp().listen(port, () => console.log(`Web app is listening on port ${port}`));

const bot = createBot();
runBot(bot);
setInterval(() => releaseExpired().catch((e) => console.error('Cleanup failed:', e.message)), 60_000);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, async () => {
    await bot.stop().catch(() => {});
    process.exit(0);
  });
}
