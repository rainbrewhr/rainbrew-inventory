# Design rules — Rainbrew Inventory System

These keep the app from drifting into generic "template" styling. Check a change against them before it ships.

**One accent.** Terracotta (`--accent`, text version `--accent-ink`) is the only brand accent. Green / amber / red are *status* colours, used only to say stock health or request state. "Received" is ink, "released" is the accent. No second hue.

**One grey family.** Warm browns only (`--bg`, `--panel`, `--panel2`, `--line`, `--mute`). No cool blue-greys.

**One radius scale.** 4 (micro: bars, tabs) · 8 (controls, rows, tags) · 12 (cards, tiles) · 20 (sheets, logo tile) · pill (chips, status, floating buttons) · circle (avatars). Nothing else.

**No decoration.** No glass / blur, no glows, no mesh or purple gradients, no confetti or sparkles. The only gradient is the rainbow hairline above the sidebar, because the logo has one.

**Icons, not emoji.** Every icon is from the inline icon set in `app.js`. No emoji or symbol characters as icons (plain `+` inside a `<select>` option is fine).

**One label per intent.** Receive = "Receive delivery". Request = "New request" (open the form) / "Send request" (submit). Buy = "Request to buy". Count = "Stock count". Waste = "Waste". Log = "Log release" (stock taken without a request); "Release requests" is for stock a station asked for. Pages: Home, Stock, Stock room, Buying, Requests, Records, Manage.

**Emphasis stays in the family.** Emphasise with weight or italic of the same typeface (the greeting name is Fraunces italic). Never drop a different font into a heading.

**Motion earns its place.** No animation on tab switches (used 100+ times a day). Press feedback is a quick scale-down on press-in. Popups and the side panel animate in under 300 ms. Everything respects reduced motion.

**Readable.** Text contrast at least 4.5:1 on both themes. Tap targets at least 44 px on phones. Quantities use tabular numerals and thousands separators (18,000).

**Every state is designed.** Loading shapes match the screen they stand in for. Empty states say how to fill them. Errors are inline and specific (offline has its own message).

**Back button.** Every popup, side panel and phone menu owns one history entry (`ovOpen` / `ovRelease` in `app.js`), so Back closes the top-most one before it leaves the app. Phone sheets and the side panel can be swiped away.

**Optimistic only after the server agrees.** Stock numbers never change on screen before the database confirms; once it does, the new balance shows immediately and the catalog refreshes in the background. Pressing a tab warms the catalog so the next screen opens faster.

## Square screens (Home, Log release)

These two screens use the newer look; the other pages move to it after staff have tried it. While one is open, `<html>` has the class `nw`, which swaps the tokens. On these screens the rules below replace the accent, grey and radius rules above.

- **No boxes around content.** Spacing and hairlines group things. No rounded corners, no shadows, no cards.
- **One row.** At least 56 px high with a hairline under it: name on the left, detail on the right.
- **One control.** 48 px, square, 1 px outline (search, Taken by).
- **One main button per screen.** 48 px, square, navy fill. Everything else is a row or an underlined text button.
- **Steppers never change shape.** − quantity + is always there, muted at 0, and the quantity can be typed.
- **Colour.** Navy for the main button and the selected tab. Amber and red only for stock state, always with words ("2 out", "Only 6 kg in the system").
- **System font.** Weight makes hierarchy, not a second typeface.
- **Logging is safe to repeat.** A log keeps one key until the server answers, so trying again after a lost signal never deducts twice.
