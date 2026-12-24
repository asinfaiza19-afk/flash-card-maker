# Flashcard Maker

## Run
1. Install Node.js 24 or newer.
2. Copy `.env.example` to `.env` and fill in your Anthropic API key and a password.
3. `node --env-file=.env server.js`
4. Open http://localhost:3000 (any username, your password).

Decks are saved in `flashcards.db`. Uploaded files stay in the browser.

## Deploy
Use a Node host with HTTPS and a persistent disk (set `DB_FILE` to a path on it). Set the two variables in the host's settings. GitHub Pages cannot run this.
