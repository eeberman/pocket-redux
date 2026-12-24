# Pocket Redux

A quiet room to read in. `DESIGN.md` explains what it is for and why it works this way.

It runs in two ways: online behind a passphrase, or on one computer with no sign-in.

## Put it online

The app needs a Vercel project that is connected to this repository, with two things in it:

- a **private** Blob store, connected to the project (Storage tab)
- the environment variable `READER_PASSPHRASE`: 12 characters or more

Deploy again after you change either one. A new passphrase signs out every device.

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
| Enlarge a picture or chart | Click it. Click again, or press `Esc` or `Space`, to put it back |
| Write a stray thought | `N`, type it, `Enter` |
| Leave | Hold `Esc`: five seconds off work, one second at work |
| Change text size or light, or see the contents | Move the pointer to the top edge |

If a site does not give its text, the link stays in the list. Open "Options" on it, open the original page,
copy the text and paste it there.

## Your library

Online, everything is in the private Blob store. On one computer, the same files are in the `data` folder:
copy that folder to make a backup.
Your place saves on the device at every page turn. It goes online every few minutes and when you leave.
Stills of charts and drawings are part of your library. Ordinary pictures still load from their website, so they need a connection.

On your own computer, the app takes stills only if `READER_CHROME` names a Chrome program. Online, it brings its own browser.

## Checks

```bash
npm test
```

```bash
npm run typecheck
```
