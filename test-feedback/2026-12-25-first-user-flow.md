# First-time user test: madesofar.com

Tested 25 December 2026 as a new, signed-out visitor, at 1280×800 and 390×844, in headless Chromium.
Nothing was published, posted or sent on the live site.

## Read this first: three versions of the code

| Version | What it is |
|---|---|
| Live site | Noticeboard design ("The noticeboard"). Its `app.js` imports `board.mjs`. **This code was not on `main` when tested.** |
| `main` at `28c7ada8` | Older purple design. This is also the revision the live Remix button hands out. |
| `d8cf5a6` | Older still. The local publishing and tester journeys were run on this one. |

Get the live code into the repository before changing the live interface. Otherwise fixes made on `main` could undo the redesign.
Each finding says where it was seen: **live**, **local** or **code** (read, not run).

## What works (live)

- Projects open, and Feedback on a card opens the project with the comment box focused.
- The share form reaches Publish without an account. Generate preview took about 3 seconds for example.com.
- Drafts are kept and offered again on the next visit to `/share`.
- No sideways scrolling on the phone home page.

## Fix first

Verified on 2026-12-25. The live noticeboard was preserved in `8903812` before the fixes. The public Made So Far listing now links to `f7afbd0`. Public links include project details. Unlisted links use generic metadata and omit the cover. Anyone with the link can still open the project.

Run `npm test` and `npm run test:browser` to repeat the checks. Sample projects and test publications stay in the local test database.


### 1. There is no easy first task (live)
Only two projects are listed, both by the site owner. The first, Vennick, needs an account, a second email address and a contract negotiation. "Account required" appears only low on its project page.

- [x] A project that needs no account comes first.
- [x] Cards show the access requirement, for example "No signup" or "Account needed", using the creator's existing access setting.

### 2. Sharing does not ask for feedback by default (live)
"Showcase my work" is ticked, so the maker is not prompted for a question. In the local run, testers then saw only "Try the main feature. What was easy, and where did you get stuck?"

Cause (code): `initial` in `public/share-flow.mjs` falls back to `showcase` when the project has no question.

- [x] "Get feedback" is ticked by default for a new project.
- [x] Goals from an agent draft link or a saved draft are still respected.

### 3. Unlisted is the default, and its effect is unclear (live)
A new project is Unlisted, described as "Anyone with the link". The review step does not say it will be missing from the noticeboard.

- [x] The last step asks clearly whether to put the project on the noticeboard.
- [x] Nothing becomes public without the maker choosing it.

### 4. Shared project links have no preview of their own (live)
`/p/{id}` returns the same title and description as the home page, with no `og:` or `twitter:` tags. A link pasted in a chat cannot show the project.

- [x] The server's HTML for a public project has its own title, description and Open Graph tags, plus an image when there is a cover.
- [x] Project text is escaped.
- [x] Decide what unlisted projects may reveal in a preview.

### 5. The remixable version has two bugs (local, run at `28c7ada8`)
Both are already fixed in the live code.

**Sample projects do not open.** Click any sample, or open `/p/waves`. The page shows "Cannot read properties of undefined (reading 'startsWith')". Samples have no URL. In `detail()` in `public/app.js`, the live code uses:

```js
demoUrl?.startsWith("https:")
```

**Feedback leaves the project.** On a project page, click Feedback or the comment count. You land on the home page, because `a.startsWith("feed")` in the click handler also matches `feedback`. The live code uses:

```js
if (/^feed[0-9]+$/.test(a)) return changeFeed(Number(a.slice(4)));
```

`changeFeed` is new in the live code, so on `main` only the condition needs to change.

- [x] Every sample opens, both by clicking and by direct link.
- [x] Feedback stays on the project and focuses the comment box.
- [x] Tests cover both.
- [x] The Made So Far listing points to the fixed revision.

## Then improve

Checked the first six items in the local browser suite and responsive layouts. External launches use Open app. Public comments and private reports share a visibility choice with separate drafts. The Collaborate tab invites the first task. Loading performance remains a separate investigation.

- [x] **Start test on phones (live):** it is about 1,300 px down the Vennick page. Move the yellow note above the screenshot and details.
- [x] **Start test (live):** for an external app it opens a report form, not the app. Open both, or make Open app the main action.
- [x] **Two feedback forms (live):** the private report and public comments sit together. Show one, with a private or public choice.
- [x] **How it works (live):** it is only in the footer, and it explains only remixing. Cover trying, sharing and getting feedback.
- [x] **Collaborate (live):** the tab is empty. Hide it until it has something, or invite people to post the first task.
- [x] **Exchange (live):** it still has the old purple sunset banner.
- [ ] **Loading (live):** projects appeared after 3.4 seconds on the first visit and 2.3 on the second. These are single measurements through a proxy, so measure again before optimising. The HTML has no `<h1>` until scripts run.

## Not tested

- Creating an account, the sign-in email, and what happens after sign-in.
- Publishing, commenting or sending a test report on the live site. Publishing and sending a report did work locally at `d8cf5a6`.
- Other browsers, real phones, and screen readers.
