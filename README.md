# PixAI Daily Credit Claimer

A browser extension for claiming daily credits on PixAI accounts you own.

## Browsers
- Chrome / Edge: load this folder as an unpacked extension (Manifest V3).
- Firefox: use `manifest.firefox.json` as the manifest when packaging for Firefox (Manifest V3 with Firefox background scripts).

## Credential storage
Account passwords are encrypted locally with AES-256-GCM. A key is derived from the user-provided master password using PBKDF2-SHA-256 (310,000 iterations). The master password is not stored. Unlock the vault to use saved accounts.

## CAPTCHA
Cloudflare challenges are not bypassed or solved by the extension. When a challenge is detected, the extension waits in five-second intervals for the browser challenge to finish. Any required human interaction must be completed in the PixAI tab.

## Claim behavior
Accounts are processed sequentially. The extension opens PixAI, uses the email login form, closes dismissible overlays, opens the profile page, and looks for the daily claim action. PixAI may change its interface; selectors and flow must be verified against the current site before relying on unattended operation.

## Development
No external dependencies or build step are required.


## Current limitations
- PixAI may change its login and profile interface. The extension uses visible UI labels and links rather than private API endpoints.
- The browser workflow has passed JavaScript/JSON syntax checks, but end-to-end login and credit-claim behavior still needs testing in a signed-in browser because the site may render account controls differently per account and locale.
- Cloudflare challenges are never solved or bypassed; the extension waits five seconds between checks.
