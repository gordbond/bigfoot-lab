# Bigfoot Lab

A small field instrument for a young Bigfoot hunter: a compass, a listening device, a track scanner, a habitat camera and voice notes. It runs in the browser as an installable web app, works offline, and is meant to be put on a spare phone or tablet.

Readings are made-up for play: every score is a percentage between 2% and 97%, and the app never confirms or debunks anything.

## Privacy

- No accounts, no analytics, no ads, no third-party code or fonts.
- After the first load the app makes no network requests. Everything it saves (voice notes and photos of prints he chooses to keep) stays on the device. Getting it off is up to a grown-up, from the Settings screen.
- `npm run check:security` checks all of this on every build.

## Developing

```
npm ci
npm run dev          # local preview
npm test             # unit tests
npm run lint         # also checks the code runs on iOS 15 Safari
npm run build
npm run check:security
```

The pixel font is Press Start 2P, used under the SIL Open Font Licence (see `public/fonts/OFL.txt`).
