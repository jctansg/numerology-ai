# Numerology AI

A Pythagorean numerology reading app — pick a life area (relationships, career, purpose, money, family, wellbeing), enter your full name and date of birth, get your six-number chart calculated on-device, and receive an AI-written reading you can keep asking about.

**Live:** https://jctansg.github.io/numerology-ai/

## Features
- Six reading categories with an optional partner chart for relationship readings
- On-device Pythagorean chart: life path, expression, soul urge, personality, birthday and personal year (master numbers 11/22/33 preserved)
- AI-written reading in four sections, plus a follow-up chat with a numerology guide persona
- Streaming replies with a stop button and markdown-lite formatting
- Conversations, readings and drafts persist in this browser
- Dark/light theme, share button, installable PWA with offline cache
- 12 languages: English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt

## Languages
English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt — pick a language in the topbar.

## AI configuration (BYOK)
- OpenAI-compatible chat-completions endpoint; enter base URL, API key, model and guide name in AI settings
- Key stays in this browser's localStorage (`numerology-ai.v1`); requests go only to your endpoint
- Replies are generated in the UI language; numerology is framed as symbolic and reflective, never as prediction or professional advice

## Requirements
- Node.js `>=22.23.4`
- npm

## Commands
Run these from the project root:

```sh
npm install
npm run dev       # local dev server at localhost:4321/numerology-ai/
npm run build     # production build into dist/
npm run preview   # preview dist/ locally
npm run astro ... # run Astro CLI commands
```

The deployable site is the `dist/` directory. It is deployed at `https://jctansg.github.io/numerology-ai/`, so `astro.config.mjs` sets `site` and `base`.

## Languages
English lives at `/`; the other 11 languages get their own routes (`/zh/`, `/hi/`, `/es/`, `/fr/`, `/id/`, `/pt/`, `/ru/`, `/ar/`, `/ja/`, `/ko/`, `/vi/`). `vn` is the internal code; it maps to the ISO `vi` prefix. Pick a language in the topbar to switch.

## Project structure
```text
src/
├── pageComponents/   Page body (Numerology.astro)
├── layouts/          Base HTML document and head metadata
├── lib/              i18n dictionaries, locale helpers, SEO, sitemap
├── pages/            Routes (/ and /[locale]/), 404 and sitemap.xml endpoint
├── scripts/          Vanilla client entrypoint (app.js)
└── styles/           Global CSS
public/
├── icon.svg
├── og-image.png
├── manifest.webmanifest
└── sw.js             Service worker (PWA offline cache)
```

## Updating content
- Site identity and canonical URL: `SITE` in `src/content.js`
- Languages and URL prefixes: `src/lib/locales.js`
- Translations: `STR` in `src/lib/i18n.js`
- Page copy and markup: `src/pageComponents/Numerology.astro`
- AI prompt and app logic: `src/scripts/app.js`

## Deployment
1. Run `npm run build`.
2. Upload the contents of `dist/` to the static host.
3. Confirm `SITE.url` in `src/content.js` and `base` in `astro.config.mjs` match the final public URL.

## License
MIT
