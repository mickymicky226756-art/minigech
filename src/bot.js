import { Bot, InlineKeyboard, InputFile } from 'grammy';
import { getSettings } from './db.js';
import { adminIds, isAdmin } from './auth.js';
import { t, fmtNumbers } from './i18n.js';
import * as S from './service.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createBot() {
  const bot = new Bot(process.env.BOT_TOKEN, {
    client: process.env.TELEGRAM_API_ROOT ? { apiRoot: process.env.TELEGRAM_API_ROOT } : {},
  });
  const appUrl = (query = '') => process.env.WEBAPP_URL.replace(/\/+$/, '') + '/' + query;
  const priv = bot.chatType('private');

  priv.command('start', async (ctx) => {
    const u = await S.upsertUser(ctx.from);
    const { brand } = await getSettings();
    const kb = new InlineKeyboard()
      .webApp(`${brand} app 🚗`, appUrl()).row()
      .text('ቋንቋ ቀይር / Change Language 🌐', 'lang');
    if (isAdmin(ctx.from.id)) kb.row().webApp('⚙️ Admin', appUrl('?page=admin'));
    await ctx.reply(`🚗 ${brand}\n\n${t('welcome', u.lang)}`, { reply_markup: kb });
  });

  priv.command('admin', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    await ctx.reply('⚙️ Admin', {
      reply_markup: new InlineKeyboard().webApp('Open admin panel', appUrl('?page=admin')),
    });
  });

  // Lets you find the number to put in ADMIN_IDS.
  priv.command('id', (ctx) => ctx.reply(`Your Telegram ID: ${ctx.from.id}`));

  priv.callbackQuery('lang', async (ctx) => {
    await ctx.answerCallbackQuery();
    const { brand } = await getSettings();
    await ctx.reply(
      `🚗 ${brand}\n\nMaaloo Afaan filadhaa.\n──────────\nእባክዎ ቋንቋ ይምረጡ\n──────────\nPlease select your language.`,
      {
        reply_markup: new InlineKeyboard()
          .webApp('1 🇪🇹 Afaan Oromo', appUrl('?lang=om')).row()
          .webApp('1 🇪🇹 አማርኛ', appUrl('?lang=am')).row()
          .webApp('1 🇬🇧 English', appUrl('?lang=en')),
      },
    );
  });

  priv.on('message:contact', async (ctx) => {
    // Only accept the sender's own number, not a forwarded contact card.
    if (ctx.message.contact.user_id !== ctx.from.id) return;
    const u = await S.upsertUser(ctx.from);
    await S.setPhone(ctx.from.id, ctx.message.contact.phone_number);
    await ctx.reply(t('phoneSaved', u.lang));
  });

  priv.callbackQuery(/^(ok|no):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
    const approve = ctx.match[1] === 'ok';
    let note = approve ? '✅ APPROVED' : '❌ REJECTED';
    try {
      await S.decideOrder(ctx.from.id, Number(ctx.match[2]), approve);
    } catch (e) {
      if (!(e instanceof S.AppError)) throw e;
      note = 'ℹ️ Already handled';
    }
    await ctx.answerCallbackQuery({ text: note });
    await ctx.editMessageCaption({ caption: `${ctx.callbackQuery.message.caption}\n\n${note}` });
  });

  bot.catch((e) => console.error('Bot error:', e.error?.message || e.message));

  S.setNotifier({
    async user(id, body) {
      try {
        await bot.api.sendMessage(id, body);
      } catch (e) {
        const wait = e.parameters?.retry_after;
        if (wait) {
          await sleep(wait * 1000);
          await bot.api.sendMessage(id, body).catch(() => {});
        } // otherwise the person blocked the bot; they still see it in the app
      }
      await sleep(40); // stay under Telegram's 30 messages per second
    },
    async adminsNewOrder(orderId) {
      const o = await S.orderDetails(orderId);
      const caption = [
        `🆕 Order #${o.id} - ${o.title}`.slice(0, 200),
        `👤 ${o.full_name}`,
        `📞 ${o.phone}`,
        `🎟 ${fmtNumbers(o.numbers)}`,
        `💰 ${o.amount.toLocaleString('en-US')} Birr`,
        o.sender_account && `🏦 From: ${o.sender_account}`,
      ].filter(Boolean).join('\n');
      const reply_markup = new InlineKeyboard().text('✅ Approve', `ok:${o.id}`).text('❌ Reject', `no:${o.id}`);
      for (const id of adminIds()) {
        await bot.api
          .sendPhoto(id, new InputFile(o.receipt, o.receipt_mime === 'image/png' ? 'r.png' : 'r.jpg'), { caption, reply_markup })
          .catch((e) => console.error(`Could not message admin ${id}:`, e.message));
      }
    },
  });

  return bot;
}

/** Keeps the bot running; a network problem never takes the website down with it. */
export async function runBot(bot) {
  for (;;) {
    try {
      const { brand } = await getSettings();
      await bot.api.setMyCommands([{ command: 'start', description: 'Open the app' }]);
      await bot.api.setMyDescription(`🚗 ${brand}\n\nBaga gara Bot keenyaa dhuftan.\nወደ Botችን እንኳን በደህና መጡ።\nWelcome to our Bot.`);
      await bot.api.setChatMenuButton({
        menu_button: { type: 'web_app', text: 'Open', web_app: { url: process.env.WEBAPP_URL } },
      });
      await bot.start({ onStart: (me) => console.log(`Bot @${me.username} is running`) });
      return; // stopped on purpose
    } catch (e) {
      console.error('Bot stopped, retrying in 10s:', e.message);
      await sleep(10_000);
    }
  }
}
