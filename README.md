<p align="center">
  <a href="https://github.com/Virus7976/Obsi-Clips/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Virus7976/Obsi-Clips?style=for-the-badge&label=release&color=7C4DFF&labelColor=000000"></a>
  <a href="https://community.obsidian.md/plugins/clips"><img alt="Downloads" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%22clips%22%5D.downloads&label=downloads&style=for-the-badge&color=7C4DFF&labelColor=000000"></a>
  <img alt="Obsidian 1.13.2 or newer" src="https://img.shields.io/badge/Obsidian-1.13.2%2B-7C4DFF?style=for-the-badge&labelColor=000000">
  <a href="LICENSE"><img alt="Licence MIT" src="https://img.shields.io/badge/licence-MIT-7C4DFF?style=for-the-badge&labelColor=000000"></a>
</p>

<p align="center"><img src="docs/ecosystem/icons/clips-large.png" width="112" alt="Clips icon"></p>

<h1 align="center">Clips</h1>

<p align="center">
  <b>Use the clips you save.</b><br>
  Clips reads the highlights in your vault and puts the right ones next to the note you are writing. It counts how often you use each clip and where. Each day it brings back a few clips you forgot.
</p>

<p align="center">
  <a href="https://community.obsidian.md/plugins/clips"><b>Get it in Obsidian</b></a>
</p>

<!-- obsi-family:start -->
<p align="center">
  <a href="https://github.com/Virus7976/obsidian-web-clipper-YouTube-android-Private"><img src="docs/ecosystem/icons/obsitube.png" width="30" alt="ObsiTube"></a>
  <a href="https://github.com/Virus7976/obsiread"><img src="docs/ecosystem/icons/obsiread.png" width="30" alt="ObsiRead"></a>
  <a href="https://github.com/Virus7976/Obsi-Learn"><img src="docs/ecosystem/icons/obsilearn.png" width="30" alt="ObsiLearn"></a>
  <a href="https://github.com/Virus7976/Obsitime"><img src="docs/ecosystem/icons/obsitime.png" width="30" alt="ObsiTime"></a>
  &nbsp;&middot;&nbsp;
  <a href="https://community.obsidian.md/plugins/hours"><img src="docs/ecosystem/icons/hours.png" width="30" alt="Hours"></a>
  <a href="https://community.obsidian.md/plugins/clips"><img src="docs/ecosystem/icons/clips.png" width="30" alt="Clips"></a>
  <a href="https://community.obsidian.md/plugins/reel"><img src="docs/ecosystem/icons/reel.png" width="30" alt="Reel"></a>
  <a href="https://community.obsidian.md/plugins/spaced-writing"><img src="docs/ecosystem/icons/spaced-writing.png" width="30" alt="Spaced Writing"></a>
  <br><sub>Part of the <a href="#part-of-the-obsi-family">Obsi family</a>: four Android apps and four Obsidian plugins that share one vault.</sub>
</p>
<!-- obsi-family:end -->

Clips is part of the Obsi apps. It works with the clips from ObsiTube, ObsiRead, ObsiLearn, Obsi Bible, Readest, the Obsidian Web Clipper and any `==marked==` text. It works on desktop, phones and tablets.

![The library with the side bar](docs/media/library.png)

## Start

1. Install and turn on the plugin.
2. A short setup asks where your clips are. Press **Use my whole vault** if you do not use folders: every note with highlights counts. Or tick the folders that hold clips and press **Use these folders**. It shows how many clips each folder has.
3. The library opens. The side bar on the right shows **Clips for this note**.

You can change this at any time in **Settings → Clips → Where clips are**.

### On a phone or tablet

1. Install the plugin from **Settings → Community plugins** on the phone, or sync the plugin folder from your computer.
2. The same setup opens on first start.
3. Open the library from the ribbon (the quote icon) or the command palette.
4. **Clips for this note** sits in the right side bar. Swipe from the right edge to open it. The buttons at its top search deeper with AI, put a clip in, open the library and change the card look.

All buttons on a phone are big enough to tap. Card buttons are always visible, not only on hover.

## Commands

None has a key at first. Set keys in **Settings → Hotkeys**: search for "Clips". The ones about "the clip at the cursor" show only when the cursor is on a clip: in its own note, or on a clip you put in your note (a quote, an embed or a link to it).

| Command | What it does |
|---|---|
| **Find and cite** | One search over everything you saved: clips, and with **Reel** and **Spaced Writing** on, film quotes and topics too. See [Find and cite](#find-and-cite). |
| **Insert a clip** | Opens the clip picker. The clips that fit your note come first. With text selected, it searches for clips like that text and puts the clip after it. With no note open, it asks which note. |
| **Open library** | Opens the library, or goes to it, with the cursor in its search. |
| **Search in side bar** | Opens the side bar with the cursor in its search, even while you write in a note. Escape clears the search, and Escape again goes back to your note. The side bar tab that was there before comes back when you put a clip in. |
| **Search deeper with AI** | With AI set up, AI looks deeper for what is in the search box of the library or side bar, and the list moves to what it finds. It has no key of its own: give it one here. |
| **Save copied text as a clip** | Saves the text you copied as a clip in `Obsi/Clips/Inbox.md`. When the copied text ends with a web address, as a copy from a browser often does, the clip links to it. Text that is a clip already is not saved twice. |
| **Gather highlights for this note** | Lists the clips saved for this note first (from For in the Obsi apps, or **Save for a note…** here), then the clips that fit the note you write, ticked, grouped by source, person or idea, tag or colour. Reel quotes and Spaced Writing topics that fit the note are there too, and **Find more…** adds anything you saved. **Put in** makes an outline at the cursor: a heading for each group and each clip cited the default way, so you can write around them. |
| **Show notes with highlights saved for them** | Every note with highlights saved for it and not put in yet, the latest first. Enter opens the note with Gather. A highlight is saved for a note with a `#for/Note-name` tag, which the Obsi apps write and a clip's menu adds. |
| **Go to a person, place or idea** | Search the people, places, works and ideas from the Obsi apps' analyses. Enter opens the note, and the side bar lists their clips. Ctrl+Enter shows their clips in the library. |
| **Open the original of the clip at the cursor** | The video at the second, the web page at the words, the book at its page. |
| **Open the clip at the cursor where it was clipped** | From a quote or link in your note to the clip in its own note. |
| **Show where the clip at the cursor is used** | Every note that quotes, embeds or links to it. |
| **Change the colour of the clip at the cursor** | Pick a colour by its name or your word for it. Undo is in the notice. |
| **Name highlight colours** | Give a colour your own word, like Idea for Yellow. |
| **Make this Web Clipper note a clip** | Puts a Web Clipper note in the Obsi apps' shape. See [Clip from the web](#clip-from-the-web). |

Everything else is in the library's **⋯** menu, the right-click menu in a note, and Settings.

## What it does

### Clips for this note

The side bar reads the note you are writing and shows the 5 clips that fit it best. Press **Show all** to see the rest. Each clip is two lines and its source. It does not change while you type: it updates when you stop for a few seconds. Clips you already used in this note are in their own list at the top. Drawings get no clips.

Pick the look in **Settings → Clips → Side bar → Look**: **Calm** (two lines and the source), **Detailed** (more text, uses, and why it fits) or **Text only** (just the words). **Clips at first** sets how many show before Show more.

- Tap the arrow to put a clip in at the cursor.
- On desktop, drag a clip into the note.
- Type in the search box to look through all clips. It takes `#tag`, `is:unused` and `type:film` too.
- **Filter**, **Sort** and **Group** at the top have the same choices as the library. With a filter on, the clips that fit your note come first.
- When the note's name or a link in it names a book or film, a pill like "Breach · 23" shows. Click it to see only those clips.

**Follow the paragraph** (the radar button at the top): the side bar shows the clips that fit the paragraph at your cursor, not the whole note. Under them are **Your notes** and **Words** that fit the same paragraph. Open a note to see its pieces, the shared words lit; **Insert** puts one in as a quote. This was the Nearby plugin; it is part of Clips now.

When the open note is a clip note (a book, video or article), the side bar shows the clips in that note instead.

![The side bar on a phone](docs/media/phone-panel.png)

### Insert a clip

Run **Insert a clip**, or right-click in a note and pick **Insert a clip**. Before you type, the clips that fit your note are at the top. Type a few letters to search: exact words come first, then the start of words, then small typos.

Select some text first to find clips like it. The picker searches with its two strongest words, and the clip goes in after your text, never over it.

- **Enter** opens the part picker (below).
- **Shift+Enter** puts all of the clip in at once.
- **Ctrl+Enter** (Cmd on a Mac) copies it.

### Find and cite

Run **Find and cite** to search everything you saved in one list: your clips, your film quotes from **Reel** and your topics from **Spaced Writing**, when those plugins are on. The icon on each row says what it is.

Before you type, what you saved for this note is on top, then what the note links to (its book, film, people and ideas), then what shares its tags. Type to search: the best match comes first, and closeness to your note breaks a tie. Things already in your note go last. `#tag`, `from:`, `since:7`, `color:` and `type:quote` (or `type:topic`) work for all of it.

**Enter** cites it the way its own plugin does: a clip opens the part picker (or goes in your way), a film quote goes in Reel's style, a topic goes in as a heading to write under. The other keys keep their meanings: for a clip, Shift+Enter puts all of it in and Ctrl+Enter copies it; for a film quote, Shift+Enter cites it inline, Alt+Enter adds your note and Ctrl+Enter opens it; for a topic, Shift+Enter puts a link and Ctrl+Enter opens it. The keys at the bottom follow the row you are on.

Nothing runs until you open it, and each plugin lists what it already has. For plugin makers: see `src/find.ts` for the small API.

### Pick the words and the way

Enter on any clip (in search, the side bar or the library) opens the part picker. Click a clip in the side bar to open it too.

![The part picker](docs/media/part-picker.png)

- `j` `k` or the arrow keys move. The whole clip shows beside the list and scrolls with you: where you are has a grey mark, what you pick is highlighted. `Space` picks a sentence. `Shift` with an arrow picks a run of them. `a` picks all.
- Or select any words with the mouse. What you select wins.
- Pick nothing to put in all of it.
- **Enter** puts it in the default way. A **number** puts it in that way once: `2` quote, `3` inline quote, `4` footnote and so on.
- **Ctrl+Enter** copies it instead.

Sentences that are not next to each other are joined with "…".

The ways Clips comes with:

| Way | What it puts in |
|---|---|
| Quote callout | `> [!quote] [[Book]] · Page 4` then the words |
| Quote | `> the words` then `> — [[Book]], Page 4` |
| Inline quote | `“the words” ([[Book]], Page 4)` in the line you are writing |
| Footnote | `“the words”[^1]` in your line, and `[^1]: [[Book]], Page 4, Author` at the end of the note. The number counts on from the footnotes already there. |
| Embed | `![[Book#^id]]`, live from the book note. Part of a clip is quoted instead, with a link to the whole highlight: Obsidian can only embed a whole block. |
| Link | `[[Book#^id\|Book]]` in your line |
| Plain text | the words, then `([[Book]])` |

![A footnote put in](docs/media/footnote.png)

Every way is a template you can change in **Settings → Putting clips in**. Add your own, remove, reorder (the order gives the number keys), and pick the one Enter uses. Each way shows a preview with one of your clips. Fields: `{{text}}`, `{{link}}`, `{{blocklink}}`, `{{embed}}`, `{{linktext}}`, `{{source}}`, `{{author}}`, `{{where}}`, `{{wherelink}}`, `{{page}}`, `{{time}}`, `{{url}}`, `{{note}}`, `{{tags}}`, `{{date}}`, `{{fn}}`. A part in `{{#page}}…{{/page}}` shows only when the clip has a page.

**Link text** sets how every link to a book reads, for example `{{source}}{{#page}}, p. {{page}}{{/page}}` gives `[[Meditations|Meditations, p. 12]]`.

A quote callout looks like this:

```markdown
> [!quote] [[Letters from a Stoic]] · Page 4
> Nothing, Lucilius, is ours, except time.
```

For a video clip, the time is a link that opens the video at that second.

![Insert a clip](docs/media/put-clip.png)

### Times used

Each clip shows how often it is used: **Used 2×**. Tap it to see each note that uses it and open one.

A clip counts as used when a note:

- embeds it (`![[Book#^clip-abc123]]`),
- links to its block (`[[Book#^clip-abc123]]`), or
- has the clip text pasted in (turn this off in **Counting uses**).

A clip's own note never counts as a use of it. With folders, notes inside your clip folders do not count either, so two books that share a quote do not count as uses of each other. A clip you put in as a quote is a use, never a second copy of the clip. Add more folders to ignore, like templates, in **Counting uses**.

In your clip notes, each used clip shows a small **Used 3×** at its end, in both editing and reading view. Turn it off in **Counting uses**.

### The library

Every clip in one place. It looks like a Bases cards view: the clips fill the page in columns, and each card shows its source and how often you used it. Pick **Text only** in settings for one plain list.

![The library as cards](docs/media/library-cards.png)

- **Search** with words, `#tag`, `is:unused`, `is:used`, `is:starred`, `is:archived`, `is:noted`, `is:today`, `is:analysed`, `about:lovelace`, `color:green` (or your word for a colour, `color:idea`), `type:book`, `from:breach` (a word of the source or author) or `since:7` (clipped in the last 7 days; `2w`, `3m`, `1y` work too). The same words work in **Insert a clip**.
- **Sort** by best match, date clipped, times used, last used, source, length, colour or shuffle.
- **Reverse** any sort with the arrow button next to it.
- **Filter** by type, colour, used or not, starred or archived, has your note, date clipped, tags, people and ideas, and sources. It is one menu, like Obsidian's own. Each filter shows as a chip you can remove.
- **Group** by source, type, tag, person or idea, month clipped, colour or used or not. Tap a group to fold it.
- **Select** many clips to star, tag, copy or archive them together.
- The numbers at the top are buttons: **9 used** shows the used clips, **3 this week** shows the new ones.

The library remembers your search, sort and filters.

### Vim keys

Use Clips without the mouse, in the side bar and the library. On by default. Turn them off in **Settings → Keys**. Arrow keys always work.

| Key | What it does |
| --- | --- |
| `j` `k` | Next or last clip |
| `gg` `G` | First or last clip |
| `Ctrl+d` `Ctrl+u` | Down or up 5 clips |
| `/` | Search |
| `Enter` | In search: go to the first clip. On a clip: open the part picker |
| `Ctrl+Enter` | Put all of the clip in, the default way |
| `y` `c` | Copy as a quote |
| `o` | Open where it came from |
| `s` | Star or unstar |
| `p` | Change its colour |
| `u` | Where it is used |
| `r` | Related clips: the same people, ideas or tags, from any app |
| `Space` `za` | Show all of the clip |
| `m` | The clip's menu |
| `n` | Show more |
| `f` | Filter |
| `d` | Search deeper with AI |
| `Esc` | In search: go to the first clip. On a clip: back to your note |
| `?` | The list of keys |

![The list of keys](docs/media/keys.png)

To open Clips from a note with Vim, add this to your `.obsidian.vimrc` (needs the Vimrc Support plugin). Then `Space` `c` opens the side bar search:

```
exmap clips obcommand clips:open-panel
nmap <Space>c :clips<CR>
```

![Filters](docs/media/filter.png)

![A search](docs/media/library-search.png)

![Grouped by type](docs/media/grouped.png)

### With the Obsi apps

Clips reads what ObsiTube, ObsiRead and ObsiLearn write, and shows it where it helps. Each part shows only when there is something to show.

**Analyses.** When an app analyses a video, article or book with AI, it writes an analysis, a map, and a note for each person, place, work and idea in it. Clips reads them:

- In **Clips for this note**, each clip of an analysed note shows what the analysis makes of it, and the people and ideas it links to. A line under the title opens the analysis, its map, and its people and ideas, most linked first.
- Open the analysis or the map, and the side bar shows the clips it is about.
- Open the note of a person or an idea, and the side bar shows **Clips about** them, from every app.
- When a note you write links to a person or an idea, their clips come first under **About** and the name.
- Click a name on a clip to open its note. Right-click it for **Only clips about this**.
- The analysis, map and people notes quote the source. They are never read as your clips.

**Related clips.** Press `r` on a clip, or pick **Related clips** in its menu. It lists clips that share people, ideas or tags with it. A person in few clips counts more than one in many, and a clip from another source counts more, since it ties two things you read together. No AI is asked.

**Clips for today.** A few clips you have not used for a while, the same all day. They show in the side bar when no note is open, or when nothing fits the note. Find them with `is:today`, or **Clips for today** in the library's **⋯** menu and the side bar's Filter. A clip with an analysis that links people many of your clips share comes up more often, and so does a starred clip or one with your note. A clip used or put in during the last 30 days does not come up.

**Opening the original on a computer.** An ObsiTube link opens nothing on a computer, so a YouTube clip opens on YouTube at the same second. A film clip opens the film on IMDb. An ObsiRead clip opens the page it came from. On a phone, the app's own link opens the app, as before.

**Highlight colours.** Name a colour in an Obsi app's colour guide (Idea for Yellow), and the app writes `Highlight colours.md` into its folder. Clips reads it: the word shows beside the clip's colour dot, in Filter and in Group by colour, and `color:idea` finds them. Name colours here too, in **Settings → Highlight colours** or with **Name highlight colours**. A word here wins over the apps'. `color:` also takes a colour's name (`color:red`) or its job in the colour guide (`color:peril`).

**Films and shows.** A film clip shows its year, and a show its season and episode, from the film's note.

**.obsi files.** Drop a `.obsi` file from an Obsi app into your vault, and a notice offers **Make a clip note**. The note goes next to the file, in the shape the apps write, so every highlight is a clip at once, with its time, link, note, tags and context. Right-click a `.obsi` file for the same.

### Tidy

Open **Tidy clips** from the library's **⋯** menu, or from Settings, to find:

- **In two notes**: the same words saved twice. They count as one clip.
- **Near copies**: clips that say almost the same thing.
- **No tags**: clips with no tags. Add tags here.
- **Broken links**: embeds and links that point to a clip that is gone.

Tidy never changes your notes by itself. It shows you the clip and opens the note.

<!-- obsi-ecosystem:start -->
## Part of the Obsi family

<p align="center"><img src="docs/ecosystem/banner.png" width="880" alt="Four Android apps and four Obsidian plugins around one Obsidian vault. ObsiTube, ObsiRead, ObsiLearn and ObsiTime write into Obsi/ and your daily notes. Spaced Writing, Reel, Clips and Hours read them. GitSync on Android and Obsidian Git on your computer keep the notes the same."></p>

**Four Android apps and four Obsidian plugins. One vault, in plain markdown.**
Each app writes its notes into its own folder under `Obsi/` in your Obsidian vault. The plugins read them on
your computer. Nothing runs on a server, and every part works on its own.

| | Name | What it does | Get it |
|:-:|---|---|---|
| <img src="docs/ecosystem/icons/obsitube.png" width="40" alt=""> | [**ObsiTube**](https://github.com/Virus7976/obsidian-web-clipper-YouTube-android-Private)<br><sub>Android app</sub> | Watch YouTube and films with the words on screen. Highlight what is said and keep it as a note. | [APK](https://github.com/Virus7976/obsidian-web-clipper-YouTube-android-Private/releases/latest) |
| <img src="docs/ecosystem/icons/obsiread.png" width="40" alt=""> | [**ObsiRead**](https://github.com/Virus7976/obsiread)<br><sub>Android app</sub> | Read web pages, books and PDFs in a clean reader. Highlight them and clip them to your vault. | [APK](https://github.com/Virus7976/obsiread/releases/latest) |
| <img src="docs/ecosystem/icons/obsilearn.png" width="40" alt=""> | [**ObsiLearn**](https://github.com/Virus7976/Obsi-Learn)<br><sub>Android app</sub> | Your video courses from a folder, a NAS, Drive or a feed. Highlight what the teacher says. | [APK](https://github.com/Virus7976/Obsi-Learn/releases/latest) |
| <img src="docs/ecosystem/icons/obsitime.png" width="40" alt=""> | [**ObsiTime**](https://github.com/Virus7976/Obsitime)<br><sub>Android app</sub> | Track your time with one tap, rate how it went, and find it in your daily notes. | [APK](https://github.com/Virus7976/Obsitime/releases/latest) |
| <img src="docs/ecosystem/icons/hours.png" width="40" alt=""> | [**Hours**](https://github.com/Virus7976/Time-tracker-integration-)<br><sub>Obsidian plugin</sub> | The ObsiTime timer inside Obsidian. Start, stop, and read your days back like a diary. | [Plugin](https://community.obsidian.md/plugins/hours) |
| <img src="docs/ecosystem/icons/clips.png" width="40" alt=""> | [**Clips**](https://github.com/Virus7976/Obsi-Clips)<br><sub>Obsidian plugin<br><b>you are here</b></sub> | Puts the highlights that fit the note you are writing beside it, and brings back ones you forgot. | [Plugin](https://community.obsidian.md/plugins/clips) |
| <img src="docs/ecosystem/icons/reel.png" width="40" alt=""> | [**Reel**](https://github.com/Virus7976/2026-08-16_obsidian_plugin-movie-tracker_v1)<br><sub>Obsidian plugin</sub> | Tracks films and series. A film you watch in ObsiTube shows in its diary, with your quotes. | [Plugin](https://community.obsidian.md/plugins/reel) |
| <img src="docs/ecosystem/icons/spaced-writing.png" width="40" alt=""> | [**Spaced Writing**](https://github.com/Virus7976/obsidian-spaced-witing-repetition)<br><sub>Obsidian plugin</sub> | Spaced repetition by writing. The words and quotes you save in the apps come in too. | [Plugin](https://community.obsidian.md/plugins/spaced-writing) |

The four apps are built on one shared library, [obsi-core](https://github.com/Virus7976/obsi-core): one look, one vault setup, one review.

### How they work together

- **Highlight on the phone, use it at the desk.** Save a highlight in ObsiTube, ObsiRead or ObsiLearn. It lands in `Obsi/<App>/`. On your computer, **Clips** shows it beside the note you are writing.
- **Films go to Reel.** Watch a film in ObsiTube and keep a quote. **Reel** logs the day in its diary and shows your quotes on the film's page.
- **One timer, two screens.** Start a timer in ObsiTime. The entry goes into today's daily note, and **Hours** on your computer shows it running. Stop it on the computer and Hours asks Obsidian Git to push, so the phone has it when you open ObsiTime.
- **The timer peeks in every app.** While ObsiTime runs, ObsiTube, ObsiRead and ObsiLearn show it now and then. Tap it for Stop, Switch or Open ObsiTime.
- **One tap between apps.** Hold the bottom bar to switch apps, or swipe it sideways for the next one. A link shared to the wrong app is passed to the right one.
- **Set up once.** A new app offers "Set up like ObsiRead": the same vault and the same tags, in one tap. Your look, your saved words and your review are shared too.
- **Words you save, written about later.** A word saved in any app joins one vocabulary. **Spaced Writing** brings it into your list, and a review on either side sets the same next date.

### Sync

It is all plain markdown in your vault, so any sync that moves files works. With git, the apps and plugins
help each other:

- **On Android, [GitSync](https://play.google.com/store/apps/details?id=com.viscouspot.gitsync).** The apps ask GitSync to pull when one opens, and to push about 25 seconds after the last write. Four apps make one request. It turns itself on when the vault is a git repo (Settings › Obsidian › Git).
- **On your computer, [Obsidian Git](https://github.com/Vinzent03/obsidian-git).** Hours pushes a few seconds after you start or stop a timer.

How it avoids merge conflicts: [obsi-core/docs/gitsync.md](https://github.com/Virus7976/obsi-core/blob/main/docs/gitsync.md).
<!-- obsi-ecosystem:end -->

## Clip from the web

Clips reads what Obsidian's free **Web Clipper** browser extension saves, and treats a highlight from a web page like one from ObsiRead: it has a colour, a link that opens the page at its words, your note under it, and it shows in the side bar, the library, search and filters next to the Obsi apps' clips.

**Notes you already have.** Any note with the page's address in `source:` or `url:` (Web Clipper writes `source:`) counts as a web page:

- Its `==highlights==` are clips at any length, even one word. A highlight that runs through bold or italics, which Web Clipper writes as `==a== **==b==**`, is one clip.
- `<mark>` highlights count too, with their colour when the page gave one.
- Each clip links to the page at its words (`#:~:text=`, as ObsiRead makes them). **Open the original** scrolls the browser to them and marks them.
- The heading a highlight is under is its place, like a book's chapter.
- Web Clipper's own `{{highlights}}` list (`- the words` under Highlights) reads as web clips, not as a book.

Nothing is written into these notes until you ask. **Make this Web Clipper note a clip** (also in the note's right-click menu) puts it in the Obsi apps' shape: each highlight goes under `## Highlights` as `> ==🟡the words== [↗](link to the words)`, and the marks in the page's text go back to plain words, so a highlight is never in the note twice. Its words do not change, so its stars, tags and uses stay. Undo is in the notice.

**New clips, in the Obsi shape from the start.** Use the template:

1. In Clips settings, click **Web Clipper template**. It copies the template.
2. In Web Clipper's settings, click **Import** and paste it. Or download [obsi-template.json](web-clipper/obsi-template.json) and drop it there.
3. On a page, highlight with Web Clipper's highlighter, then clip with the **Clips (Obsi style)** template.

The note goes to `Obsi/Web`, next to the Obsi apps' notes. Each highlight is a `> ==🟡the words==` quote, with the page's title, address, author and date. A note you added to a highlight in Web Clipper goes under its quote. Web Clipper's highlights have no colour, so they all start yellow. Clips adds the link to the words when you open it. Write your own note under a highlight and it shows on the clip, as in ObsiRead. Change a highlight's colour with `p` on the clip, or **Colour…** in its menu. Selected text works when you have no highlights; with neither, the whole page is saved, and its marks count. The template uses Web Clipper's `{% for %}` loops, which need a recent Web Clipper. The older template, [clips-web-clipper.json](web-clipper/clips-web-clipper.json), still works.

## Clip formats it reads

| From | What it looks like |
|---|---|
| ObsiTube, ObsiLearn | A `>` quote with a marked line and a time link under it |
| ObsiRead | A `>` quote with a marked line and a link to the article |
| Obsi Bible | A `### Book 4:23 · BSB · Yellow` heading with a `>` quote |
| Readest | A list item with the highlight and `*page 12*`, and an optional `**Note:**` |
| Web Clipper (Clips template) | A `> ==🟡marked==` quote per highlight, under a `source:` link. Your note is the paragraph after it. |
| Web Clipper (any template) | `==highlights==` and `<mark>` in the saved page, or its `{{highlights}}` list, under a `source:` link |
| Any note | Any `==marked==` text inside a paragraph or a quote |

Plain `>` quotes with no marks can count too. Turn on **Plain quotes count** in **Where clips are**.

Your own note under a clip (the paragraph after an ObsiTube or ObsiRead quote, or Readest's **Note:**) shows under the clip.

## Meaning search

Finds clips that mean the same thing in other words. A search for "terrified" also finds a clip about fear. It runs on your device, with no AI app, no key and no cost.

![A search for "a good life" finds clips close in meaning](docs/media/meaning-search.png)

- **Get it once.** Press **Find by meaning** when a search finds nothing, or open **Settings → Clips → Meaning search → Get the meaning model**. It downloads a small model once (15 MB, from Hugging Face) and keeps 4 MB in the plugin folder.
- **In search.** Clips close in meaning show under the matches, in the side bar and the library.
- **In the side bar.** **For this note** also lists clips close in meaning, not only clips with the same words.
- **New clips** are found by meaning as soon as they come in.
- **Light.** Nothing loads until you search or the side bar needs it. Each clip's meaning takes 128 bytes. Turning it off frees the memory.
- **On every device.** A phone or computer that syncs your settings gets the model by itself, the first time it needs it. Each device finds meanings for its clips in a moment. Turn off **Get it on other devices** to stop that.
- **How close**: Close shows fewer clips, very near in meaning. Loose shows more.
- **Search deeper with AI.** With AI set up, **Search deeper with AI** shows under the results, or as a button when nothing is found. AI looks for the topic behind your search, not only its words, and keeps the clips on that topic, for it or against it, best first. AI reads in two steps: it skims a short piece of every clip and keeps the ones that may fit, then reads those in full and scores each one; only clear fits show, highest first. Your own note on a clip counts too. Search the way you remember it, even if you remember it wrong. AI's finds show under **Found by AI**. About 35 tokens a clip (about 25,000 for 700 clips), and AI is asked only when you ask; the same search again costs nothing. To use fewer tokens, set **Search deeper reads** in Settings → AI to **Likely clips**: AI then reads only the 60 clips this device thinks fit best, but it can miss some. Turn on **Enter searches deeper** in Settings → AI to ask with Enter, or set a key for the **Search deeper with AI** command; the list then moves to what AI finds.

![An empty search offers Search deeper with AI](docs/media/search-deeper.png)

The model is [potion-base-4M](https://huggingface.co/minishlab/potion-base-4M) by Minish Lab (MIT licence). It works best on words and short phrases. It does not understand a whole sentence the way a chat AI does.

![Settings for meaning search](docs/media/settings-meaning.png)

## AI (optional)

AI is off until you set it up. Everything above works without it.

When it is on, it does two small things:

- **Close in meaning.** Search and **Clips for this note** also find clips that mean the same thing with other words. These come after the exact matches, under their own heading. With **Meaning search** on, it does this instead and AI is not asked.
- **Tag ideas.** In a clip's tags, it suggests tags. It reuses your own tags where it can.

When a search finds nothing, press **Find by meaning**. AI looks for clips that mean the same thing in other words. This works even with **Find by meaning** turned off in Settings, because you asked.

It never writes text for you.

### Set it up

Open **Settings → Clips → AI → Set up AI**. One window shows every choice:

1. **On this computer.** It looks for model apps that are running: Ollama, LM Studio, Jan, GPT4All and llama.cpp. Each model they have is listed, smallest first. Small models are fast and enough. Press **Use**.
2. **On this phone (Android).** Pick **Model in an Obsi app** and press **Link**. ObsiTube, ObsiRead, ObsiLearn or Obsi Bible opens and asks if Clips may use its AI model. Press **Allow**. You come back to Obsidian, linked. If the app has no model yet, it says so: get one in that app's **Settings → AI**.
3. **On your network.** A computer in your home that runs Ollama or LM Studio. Type its address, like `192.168.1.20`, and press **Look**. In Ollama, turn on **Expose Ollama to the network**. In LM Studio, turn on **Serve on Local Network**.
4. **A service with a key.** OpenRouter, Anthropic, OpenAI, Google Gemini, Groq, Mistral, DeepSeek, xAI, or any OpenAI-style service. Pick the service and press **Get a key** if you need one. Paste the key. A small, fast model is filled in. Press **Pick** to choose another from the service's own list: the small, fast ones come first, with their price. Then press **Use this service**.

One small, fast model is enough for everything here. Each job asks for a very short answer, so a big model only costs more and is slower. Models that think before they answer are put last in **Pick**, because they use many more tokens.

Each choice is tested before it is saved. If the test fails, nothing changes, and the window says why.

No model app yet? [Ollama](https://ollama.com) and [LM Studio](https://lmstudio.ai) are free. Install one, get a small model, then press **Look again**.

### How it is kept safe

- **Models on your device stay on your device.** Clips looks for them only at `127.0.0.1`, this device's own address.
- **Keys stay out of your vault.** A key is kept in Obsidian's key store on this device. It is never in the plugin's `data.json`, so it never goes into your vault or your sync. **Remove AI from this device** deletes it.
- **A key is sent only over https,** so it cannot be read on the way. The only exception is this device itself. A plain `http` address is allowed only on this device or your home network, and never with a key.
- **The phone link asks first.** The Obsi app shows who is asking and waits for **Allow**. It listens only on `127.0.0.1`, so nothing off the phone can reach it. Every request needs the link key. Web pages are refused. The app keeps only a scrambled copy of the key, and you can remove the link in the app's **Settings → AI**. The link is accepted only if it answers a request Clips made in the last ten minutes.
- **Little is sent.** Only short pieces go out: a clip's text, or the first part of the note you are writing. Each answer is capped at a few dozen tokens. Results are kept, so the same question is never asked twice.

While Obsidian may use the phone's model, the Obsi app shows a small notification. It stops by itself after 20 minutes unused, and starts again when you open the app.

## Things to know

- **Embeds add a block id.** Putting a clip in as an embed adds a short id like `^clip-abc123` to the end of that clip in its note. If an app writes that note again from scratch, it can remove the id and the embed breaks. Obsi Bible notes are written over by the app, so Clips puts Bible clips in as quotes, not embeds. **Tidy → Broken links** finds any embed that broke.
- **The plugin never changes your clip notes**, except to add that block id when you choose an embed or a link to the highlight.
- **No work in the background.** The first count reads your notes once, then keeps the result. After that, only a note you change is read again. **Count uses again** (in the library's **⋯** menu) reads every note again if a count ever looks wrong.
- Star, archive and tags you add in the plugin are kept in the plugin's own data. Tags in your notes stay in your notes.
- **Any language.** Clips reads clips in any script: accents, Cyrillic, Greek, Arabic, Chinese, Japanese and more. Search finds them in their own letters.
- **Sync.** Star, archive and tags sync with the plugin's `data.json`. If another device changes them, Clips takes the new copy at once. If `data.json` is ever broken, Clips keeps a copy as `data.json.bak` and starts fresh.
- **Git.** If your vault is a git repository, you can leave these out of it: `.obsidian/plugins/clips/cache.json` (the count) and `.obsidian/plugins/clips/index.json` (the clips each note held), both made again from your notes, and the folder `.obsidian/plugins/clips/meaning/` (the meaning model, about 4 MB, got again on each device).
- **Quick to start.** Clips keeps what each note held. When Obsidian starts, it reads only the notes that changed since. **Count uses again** reads every note.
- **Edits keep your marks.** Change a few words of a clip and its star, tags and archive stay with it.
- **Search deeper** reads at most 2,000 clips, the ones most likely to fit first.

## Settings

- **Library**: Full, Compact or Text only cards.
- **Side bar**: card look, clips used in this note, clips at first, what Show more shows, the most clips listed, when it finds clips again, clips for drawings, and open on start.
- **Where clips are**: the whole vault or only some folders, marked text, plain quotes, and the shortest clip to count.
- **Putting clips in**: the way Enter uses, the part picker on or off, the link text, and the list of ways, each a template you can edit.
- **Counting uses**: pasted text counts or not, folders to ignore, and the **Used 3×** marks.
- **Meaning search**: get or remove the model, in search, in the side bar, how close, and other devices.
- **AI**: set up, change or remove AI, find by meaning, and tag ideas. See above.
- **Part of the Obsi family**: the other Obsi apps and plugins, each with a link to get it.

## Install by hand

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/Virus7976/Obsi-Clips/releases/latest). Put them in `<your vault>/.obsidian/plugins/clips/`. Turn the plugin on in **Settings → Community plugins**.

## Build

```bash
npm install
npm run build
npm test
npm run lint
```

## License

MIT
