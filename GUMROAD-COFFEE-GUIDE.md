# Gumroad Coffee (tip jar): setup guide and how to add it to the site

Prepared for geo-server-data-downloader.com. Facts below come from Gumroad's Help Center article "Selling services" (checked 8 Dec 2026). Gumroad changes things, so confirm on the screens as you go.

## 1. What it is
A "Coffee" product is Gumroad's tip jar. Visitors choose an amount and pay; you get it like a normal sale. It is separate from the paid products you sell.

## 2. Before you start (eligibility)
- The account must be at least 30 days old. This is the 25-day wait you mentioned.
- An older version of Gumroad's help text also said you need at least one payout first. Check the New product screen: if Coffee is greyed out, it will say why.
- Get these ready now so you are not blocked later: confirmed email address, a payout method (bank or PayPal, whichever Gumroad supports for Pakistan), and the identity or tax details Gumroad asks for. Check the Payouts page in Settings today.

## 3. Create the Coffee product (day 30)
1. Log in to Gumroad and open **Products**.
2. Click **New product** and choose the **Coffee** type (it sits under the service types).
3. Fill in the form:
   - **Header:** a short line, for example "Support free GIS tools".
   - **Message:** two or three sentences on what tips pay for (hosting, the domain and new converters). Keep it honest and simple.
   - **Suggested amounts:** set a default amount and optionally two more. Supporters can also type any amount. Suggested: $3 default, plus $5 and $10.
   - **Button text:** choose Donate, Support or Tip. "Support" fits a free tool best.
4. Add a cover or profile image if the page lets you.
5. Save and **Publish**. Tips only start once it is published.

Notes from Gumroad: you can have only one Coffee product per account, you cannot add downloadable content to it, tips show up in your Sales dashboard, and supporters get an email receipt.

## 4. Your link
- The address is fixed: `https://YOURUSERNAME.gumroad.com/coffee`. You cannot change the path.
- You can attach a custom domain to it if you ever want, for example `support.geo-server-data-downloader.com`. This is optional. Use the plain Gumroad link first.
- Open the link in a private browser window to confirm it loads for someone not logged in.

## 5. Add it to the site (2 minutes)
The button is already built into the new Header files. It stays hidden until you give it a link.
1. Open `src/config/app.ts`.
2. Set the link:
   `SUPPORT_URL: 'https://YOURUSERNAME.gumroad.com/coffee',`
3. Commit and push. Vercel redeploys and the yellow "Buy me a coffee" button appears in the header, and in the mobile menu.
To remove it later, set `SUPPORT_URL: ''` again.

How it looks: icon only below 1280px wide (with a tooltip), and the full "Buy me a coffee" label on wider screens. The link opens in a new tab.

## 6. Tips for getting supporters
- Place the link where people have just got value: the converter's "Download" result and the end of blog guides. Ask me and I will add a small line there.
- Mention it once in your Stack Overflow answer profile and LinkedIn posts, not in every post.
- Thank people: Gumroad lets you send messages to buyers from the Sales dashboard.
- Expect small and slow income at first. Treat it as a bonus.

## 7. Things to check yourself (the help page does not say)
- Gumroad's fee on tips and any payment processing fee.
- The minimum amount for a tip.
- Payout schedule and the minimum payout to Pakistan.
- Tax reporting rules for your country.
Look at Gumroad's Pricing page and Payouts settings, or ask Gumroad support.

## 8. AdSense note
A support link is allowed and does not hurt approval. Keep it a plain link. Do not put "click here to support" popups or banners over the content.

## 9. Checklist
- [ ] Payout method added and verified in Gumroad
- [ ] Day 30: New product > Coffee, fill header, message, amounts, button text
- [ ] Publish and test the link in a private window
- [ ] Put the link in `SUPPORT_URL` in `src/config/app.ts`, push
- [ ] Check that the button shows on desktop and in the phone menu
