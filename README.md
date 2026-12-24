# Pocket Redux

A quiet room to read in. `DESIGN.md` explains what it is for and why it works this way.

It runs in two ways: online behind a passphrase, or on one computer with no sign-in.

## Put it online

The app needs a Vercel project that is connected to this repository, and two settings in that project:

| Setting | Where it comes from |
|---|---|
| `DATABASE_URL` | Storage tab, create a Neon Postgres database, and connect it to the project |
| `READER_PASSPHRASE` | You choose it: 12 characters or more. Settings, Environment Variables |

Deploy again after you change a setting. A new passphrase signs out every device.

## Run it on one computer

You need [Node.js](https://nodejs.org) 22.18 or later, and Chrome or Edge.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Then open <http://localhost:4747>. To give it its own window, choose "Install" in the browser's address bar.
The server must run while you read.

## Use it

| You want to | Do this |
|---|---|
| Add something | Paste a link or text on the list, or drop a file there: PDF, EPUB, Word (.docx), HTML, Markdown, text |
| Turn the page | `→`, `Space`, or click the right page. `←` goes back |
| Write a stray thought | `N`, type it, `Enter` |
| Leave | Hold `Esc`: five seconds off work, one second at work |
| Change text size or light, or see the contents | Move the pointer to the top edge |

If a site does not give its text, the link stays in the list. Open "Options" on it, open the original page,
copy the text and paste it there.

## Your library

Online, everything is in the Postgres database. On one computer, everything is in the `data` folder:
copy that folder while the app is stopped to make a backup.
Pictures in web articles still load from their website, so they need a connection.

## Checks

```bash
npm test
```

```bash
npm run typecheck
```
