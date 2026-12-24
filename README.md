# Pocket Redux

A quiet room to read in, on your own computer. `DESIGN.md` explains what it is for and why it works this way.

This is the first version. It runs on one computer. The phone comes later.

## Start it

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

Everything is in the `data` folder. Copy that folder while the app is stopped to make a backup.
Pictures in web articles still load from their website, so they need a connection.

## Checks

```bash
npm test
```

```bash
npm run typecheck
```
