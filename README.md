# Car raffle Telegram bot + mini app

## Set up

1. **Bot:** in Telegram open @BotFather, send `/newbot`, copy the token.
2. **Your ID:** message @userinfobot to get your Telegram ID. (After setup, `/id` in your own bot also shows it.)
3. **Database:** in Neon, reset the database password, then copy the new connection string. Tables are created automatically on first start.
4. **Hosting:** the app needs a public `https://` address and Node.js 20 or newer. On Render, Railway or a VPS:
   - Build command: `npm install`
   - Start command: `npm start`
   - Run only ONE copy, and use a plan that does not go to sleep (the bot stops answering while asleep).
5. **`.env`:** fill in `BOT_TOKEN`, `ADMIN_IDS`, `DATABASE_URL`, `WEBAPP_URL`. On Render or Railway, enter the same names in the Environment page instead of uploading `.env`.
6. Start it, open your bot, send `/start`.

Never put `.env` on GitHub (`.gitignore` already blocks it).

### Try it on your own computer

    npm install
    npx cloudflared tunnel --url http://localhost:3000

Put the `https://...trycloudflare.com` address it prints in `WEBAPP_URL`, then run `npm start` in a second terminal.

## First things to do as admin

Open the **Admin** tab in the app (or send `/admin`):

1. **Settings:** business name, support username.
2. **Payments:** add your Telebirr / bank accounts.
3. **Cars:** add a car, photos, price, number of tickets, end date.

New orders arrive in your bot chat with the receipt and Approve / Reject buttons. Open the bot and press Start once yourself, or Telegram will not let it message you.

## Numbers sold in person

Cars → **Add a car** or **Edit** → "Numbers sold in person". Tap numbers, or type them like `1-50, 77, 120`, and press Save. Nobody can then buy them in the app, and they are in the draw. Add the buyer's name and phone so you can reach them if they win. Save once per buyer.

## Rules the app follows

- A number can only belong to one order. It is held for 60 minutes (`RESERVE_MINUTES`) while the buyer pays.
- "Sold" counts orders with a receipt sent or approved. Rejected orders free their numbers.
- The winner is picked at random from approved tickets, after the end date or when all tickets are approved. It happens once and cannot be repeated or chosen by hand.
- A car with orders cannot be deleted, only hidden.

## Change the texts

App: `public/i18n.js`. Bot messages: `src/i18n.js`.

## Tests

    TEST_DATABASE_URL=postgresql://... npm test     (use an EMPTY test database, never the real one)
