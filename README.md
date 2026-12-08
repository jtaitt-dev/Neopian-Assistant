<p align="center">
  <img src="src/assets/icon.svg" width="72" height="72" alt="Neopian Assistant compass">
</p>

<h1 align="center">Neopian Assistant</h1>

<p align="center">
  A Chrome companion for Neopets dailies, shop pricing, and item watchlists.
</p>

<p align="center">
  <a href="https://github.com/jtaitt-dev/Neopian-Assistant/releases/latest"><strong>Download the latest release</strong></a> ·
  <a href="#get-started">Install</a> ·
  <a href="docs/USER_GUIDE.md">User guide</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

> Neopian Assistant is an unofficial fan-made extension and is not affiliated with, endorsed by, or
> sponsored by Neopets.

## Dashboard

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="docs/images/7.15/dailies-ivory.png" width="360" alt="Ivory Dailies dashboard showing Ready, Cooldown, and All filters, Bank Interest on cooldown, and separate Open and Mark claimed controls">
      <br><strong>Dailies</strong>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="docs/images/7.15/pricing-midnight.png" width="360" alt="Midnight Auto Pricing dashboard comparing current and suggested prices, with a 66 percent reduction unchecked">
      <br><strong>Auto Pricing</strong>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="docs/images/7.15/kauvara-ivory.png" width="360" alt="Kauvara dry-run watchlist showing two items in stock and one unavailable item">
      <br><strong>Kauvara</strong>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="docs/images/7.15/shop-wizard-midnight.png" width="360" alt="Shop Wizard dry-run watchlist monitoring two items under a 2,500 NP ceiling, with one result ready to review">
      <br><strong>Shop Wizard</strong>
    </td>
  </tr>
</table>

_Screenshots from the published 7.15.0 build in Chrome with synthetic shop listings._

| Tab             | What it does                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| **Dailies**     | Search and organize routines, filter by availability, and see when a cooldown ends.                  |
| **Pricing**     | Scan Shop Wizard prices from your own shop stock page and review the changed prices before applying. |
| **Kauvara**     | Watch up to 100 exact item names and review one listing at Kauvara’s listed price.                   |
| **Shop Wizard** | Watch up to 10 exact item names and review one listing within your configured Neopoint limit.        |

Dailies that start a cooldown after a confirmed Neopets result include Advent Calendar, Anchor
Management, Giant Jelly, Giant Omelette, and Healing Springs. Use **Mark claimed** for other
routines after completing the activity on Neopets.

In **Pricing**, unlisted items and reductions of 50% or more start unchecked. Select a row
explicitly to include it. All three shop tools are off by default and start in dry-run mode.
Kauvara’s live purchase flow requires you to complete Neopets’ official verification before the
extension submits the exact listed-price offer. The
[workflow guide](docs/USER_GUIDE.md#feature-guide) covers review steps, limits, and verification.

<details>
<summary><strong>Toolbar popup and settings</strong></summary>

### Toolbar popup

<p align="center">
  <img src="docs/images/7.15/toolbar-popup.png" width="322" alt="Chrome toolbar popup on the shop stock page with Open Auto Pricing, Settings, and the assistant switch">
</p>

The toolbar opens the dashboard tool for the current Neopets page. It also gives you quick access to
Settings and the global assistant switch.

### Settings

![Midnight settings showing section navigation, theme and density controls, Reset panel, and saved feedback](docs/images/7.15/settings-midnight.png)

Choose Light, Dark, or System appearance and Comfortable or Compact density. You can drag, resize,
and minimize the on-page dashboard. **Reset panel** restores its default geometry.

</details>

## Get started

**Requires Chrome 114 or later.**

1. Open [the latest GitHub release](https://github.com/jtaitt-dev/Neopian-Assistant/releases/latest)
   and download the extension ZIP under **Assets**. Extract it to a folder you can keep.
2. In Chrome, open `chrome://extensions/` and enable **Developer mode**.
3. Select **Load unpacked** and choose the extracted folder containing `manifest.json`.
4. Reload an open Neopets tab. Use the on-page dashboard or click the extension’s toolbar icon to
   open Dailies or the shop tool for that page.

To update an unpacked installation, replace the files in the loaded folder with the newly extracted
files. Click **Reload** on the extension’s card in `chrome://extensions/`, then refresh the Neopets
tab.

## Shop controls and privacy

Shop tools pace requests to Neopets and verify the outcome of approved shop changes. Each approved
operation is submitted once. If the outcome is uncertain, check your shop or inventory before trying
again.

Enable live shop workflows only with applicable authorization. The repository owner’s
project-specific approval covers Auto Pricing and official daily images.
[Read the workflow and policy guidance](docs/USER_GUIDE.md#known-limitations-and-policy-risk).

Settings, routines, cooldowns, watchlists, and redacted operation records stay in Chrome extension
storage. The extension uses `storage` and access to `https://www.neopets.com/*`, with shop requests
sent to fixed Neopets endpoints. Official daily images load from `images.neopets.com`. Export,
import, or clear your local data in **Settings → Data & privacy**.
[Read the privacy policy](PRIVACY.md).

## Documentation and development

- [User guide](docs/USER_GUIDE.md)
- [Changelog](CHANGELOG.md)
- [Test evidence](docs/TEST_EVIDENCE.md)
- [Contributing](CONTRIBUTING.md)
- [Security reporting](SECURITY.md)

### Build from source

Use Node.js 22 and npm, as in CI.

```sh
git clone https://github.com/jtaitt-dev/Neopian-Assistant.git
cd Neopian-Assistant
npm ci
npm run verify
npm run package
```

Load `dist/` in Chrome to test the build. The packaging command writes an extension ZIP to
`release/`. Run `npm run dev` to rebuild when source files change.

## License and attribution

The compass is original extension artwork. Official daily images remain subject to their owners’
rights and the stated project-specific approval. The bundled DM Sans and Instrument Serif typefaces
include their SIL Open Font License notices.

The extension is marked `UNLICENSED`. All rights are reserved unless the repository owner adds an
explicit software license.
