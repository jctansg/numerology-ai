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

## Run locally
Any static server from the repo root or this folder:
```bash
python3 -m http.server 8000
# → http://localhost:8000/numerology-ai/index.html
```

## Structure
```
numerology-ai/
├── index.html … vn.html   # one page per language
├── style.css              # all styles
├── app.js                 # application logic (ES module)
├── i18n.js                # dictionaries + t()/applyStaticI18n()
├── sw.js                  # service worker (PWA offline cache)
├── manifest.webmanifest   # PWA manifest
└── icon.svg / og-image.png
```

## License
MIT
