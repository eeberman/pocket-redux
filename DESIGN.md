# Pocket Redux: product design

Status: first version built. Items marked *(assumed)* were proposed and not yet confirmed.

## Goal

A reading room on a laptop. You open one piece, the rest of the computer goes away, and you finish it.
It turns leaving from a reflex into a choice.

- Main goal: focus. Second goal, built on top: remember what you read.
- Test of success after one month: you finish hard pieces that you would normally abandon,
  and you can say what they argued.

## Rule

**The app never offers you anything. It only answers when you ask.**
No suggestions, ranking, unread counts, badges, streaks, reminders or autoplay.

## A reading session

1. **Open.** The app shows the piece that you already started. If there is none, the screen is black.
2. **Read.** Full screen, dark room, two facing pages. You turn pages and never scroll.
   The page stacks at each side show your place. The phone shows one page at a time.
3. **Reflex.** You try to leave with a quick key press. The page stays, and a one-line slip appears
   at its edge. You type the thought, or ignore it and turn the page. *(assumed: it appears by itself)*
   One key also opens it at any time.
4. **Leave.** You hold a key. The page dims while you hold it. If you let go, you are back at your sentence.
   There is no lock and no password.
5. **Finish.** The text goes away. The app asks "What do you want to keep from this?"
   You write one line from memory, or skip it.
6. **Black.** The screen stays black. One click shows the full list. One more click opens a piece.

When you stop, you see your slips from that session together. *(assumed)*

## Two modes *(assumed)*

| | At work | Off work |
|---|---|---|
| Hold to leave | about 1 second | about 5 seconds |
| Teams and calls | can still reach you | covered where the computer allows it |
| Session | one piece, then it ends | as long as you like |

In both modes the list is closed while you read. To change pieces, you put the current one down first.

## The list

- Everything you saved, in the order that you saved it. Plain text, with search.
- You can put a piece down for good without finishing it. *(assumed)*
- Finished pieces show the line that you wrote.
- A link inside a piece does not open. You can send it to the list. *(assumed)*

## What goes in

Web links, PDF, EPUB, Word, HTML, Markdown, plain text and pasted text.
If a page's point is its files, such as a list of slide decks, the app names them and you choose. You asked for that page, so this is an answer and not a suggestion.
Slides show one at a time.
A post on X is a pointer: the app follows its link and keeps the article. A post without a link is kept as a short piece.

**Pictures and charts** stay small in the text. Click one, and it fills the screen. Click again, or press `Esc` or a reading key, and you are back at your sentence. It is a click and not a key, because a page can hold several pictures.
**Recordings** play where they stand, and only when you click them.
**Everything the page draws** comes through as a still picture. The server opens each link in a real browser, scrolls through it, and takes a still of every chart, interactive drawing, embed and video. This needs no work for any single site. The caption says when the original is interactive.
**Missing parts** are always named: a visual that the app finds but cannot keep leaves a note, and so does an article that a sign-in wall cuts off.
From the phone, you share a link to the app and it joins the list.

## Not in the first version

Paywall workarounds, highlighting, folders, tags, copy-locked (DRM) ebooks, more than one user.

## Known limits

- The app cannot silence notifications. The computer's Focus or Do Not Disturb setting does that.
- It is not yet known how well the app can hold Alt-Tab or Cmd-Tab, or cover a second screen,
  on the work computer. This needs a test there.
- The work computer does not allow installations, so the app is a website behind a passphrase.
- Sending a link from the phone's share menu is not built yet.
- PDF text can look small on a laptop, because PDF pages keep their original layout.

## The phone

- **Sending:** on Android, the installed app is in the Share menu. On iPhone, a shortcut does the same job. The page "Send from your phone" in the list gives the steps. The shortcut has a key that can only add links.
- **Reading:** one page at a time. A swipe or a tap at the edge turns the page, and a tap in the middle shows the controls. A PDF shows larger when the phone is sideways.
- **One place in the text:** the device that you read on last decides where every other device opens.
- **Leaving:** a phone does not let an app hold its Home gesture. The hold and the slip work inside the app only.
- **New versions:** the app takes new code by itself when you open it or go to the list.
