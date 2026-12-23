# Design rules — Rainbrew Inventory System

These keep the app from drifting into generic "template" styling. Check a change against them before it ships.

**One look on every page.** No page has its own styles for buttons, fields, rows or tabs. A change to one is made in the shared rules at the end of `style.css`.

**One accent.** Navy (`--accent`) marks the main button and the selected tab. Green, amber and red are *status* colours, used only for stock health or request state, always with words. No second hue.

**One grey family.** Cool greys only (`--panel2`, `--line`, `--mute`) on a white page.

**Square, no boxes.** No rounded corners, no shadows on the page, no cards. Space and hairlines group things. Only popups and dropdowns float.

**One size scale.** Set once in `:root`: text 14 px (`--fs`), small text 12.5 px (`--sm`), controls 40 px (`--h`), rows 46 px (`--row`). With a mouse on a PC, controls are 34 px and rows 40 px. Nothing on a page sets its own size.

**One row, one stepper, one main button.** Name on the left, detail on the right, hairline under. Steppers are always − quantity +, and the quantity can be typed. Each screen or request has one navy button; lesser actions (print, CSV, cancel, delete) are underlined text.

**Every screen size.** Under 768 px: menu drawer, one column, filters behind a Filter button, tables become compact rows, the main button stays in view on long lists. 768 to 1023 px: icon sidebar, two columns on Home and Log release. From 1024 px: full sidebar and full tables. Check 320 px to 1920 px, and a phone on its side: the page itself never scrolls sideways.

**No decoration.** No glass / blur, no glows, no mesh or purple gradients, no confetti or sparkles. The only gradient is the rainbow hairline above the sidebar, because the logo has one.

**Icons, not emoji.** Every icon is from the inline icon set in `app.js`. No emoji or symbol characters as icons (plain `+` inside a `<select>` option is fine).

**One label per intent.** Receive = "Receive delivery". Request = "New request" (open the form) / "Send request" (submit). Buy = "Request to buy". Count = "Stock count". Waste = "Waste". Log = "Log release" (stock taken without a request); Photo of a paper = "Scan paper"; "Release requests" is for stock a station asked for. Pages: Home, Stock, Stock room, Buying, Requests, Records, Manage.

**System font.** Weight makes hierarchy, not a second typeface.

**Motion earns its place.** No animation on tab switches (used 100+ times a day). Press feedback is a quick scale-down on press-in. Popups and the side panel animate in under 300 ms. Everything respects reduced motion.

**Readable.** Text contrast at least 4.5:1 on both themes. Controls and rows are at least 40 px high on touch screens; small icon buttons keep clear space around them. Quantities use tabular numerals and thousands separators (18,000).

**Every state is designed.** Loading shapes match the screen they stand in for. Empty states say how to fill them. Errors are inline and specific (offline has its own message).

**Back button.** Every popup, side panel and phone menu owns one history entry (`ovOpen` / `ovRelease` in `app.js`), so Back closes the top-most one before it leaves the app. Phone sheets and the side panel can be swiped away.

**Optimistic only after the server agrees.** Stock numbers never change on screen before the database confirms; once it does, the new balance shows immediately and the catalog refreshes in the background. Pressing a tab warms the catalog so the next screen opens faster.

**Logging is safe to repeat.** A log keeps one key until the server answers, so trying again after a lost signal never deducts twice.
