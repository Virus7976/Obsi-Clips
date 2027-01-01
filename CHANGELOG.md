# What's new

## 1.7.1 (1 Jan 2027)

- Every button on a clip is reachable by key. Tab goes into the clip's buttons (Put in note, Copy, Star, More, tags, Not yet), h and l (or Tab and Shift+Tab) move along them, Enter presses, Esc goes back to the clip, and j and k move on to the next clip. The line at the bottom and the key list say so.
- The words picker (l or Enter on a clip) is a proper keyboard list with Sidebar Jump on: j, k, gg, G, Home and End move, the number keys pick a way, and Esc closes it back onto the clip.

## 1.7.0 (31 Dec 2026)

**A shorter command list.** 10 commands instead of 21: the ways in, and what you repeat.

Removed from the command palette, and how to reach each now (a hotkey you set on one of these stops working):

- Open the original, Open where it was clipped, Show where it is used, Change the colour, Save for a note (of the clip at the cursor): the right-click menu in the note. The Menu key opens it.
- Show notes with highlights saved for them: new in the library's ⋯ menu.
- Name highlight colours: Settings → Highlight colours.
- Make this Web Clipper note a clip: Make this a clip, in the note's right-click menu in the file list.
- Undo the last change: the Undo link in the notice. Sidebar Jump walks to it.

## 1.6.0 (31 Dec 2026)

**Vim keys that go where you expect.**

- One cursor, one ring. Clips owns the keys in its side bar and library, so Sidebar Jump no longer moves a second cursor there.
- Side bar: j and k move one row in the order you see them. h folds a group or goes up to it, l opens it. gg and G go to the top and bottom, { and } go between groups, and 3j moves three rows.
- Library: h, j, k and l move across the cards as they look on screen.
- k on the first clip goes up to the toolbar. There h and l move along it, and j comes back to your clip.
- gi or / goes to the search box. Enter, Down or Esc come back to the same clip, with the search kept.
- The cursor stays on your clip when a new clip arrives, a group folds, the list refreshes or a menu closes.
- A key hints line at the bottom shows the keys of the row you are on. Turn it off in Settings, under Keys, "Key hints".
- Esc after a menu stays in Clips, and focus goes back to the card you were on, also after every pop-up.
- "Show all", "Show more", "Gather" and "Search deeper" can be reached with keys. Show more puts you on the first new clip.
- Library select mode: Enter and Space tick a clip, Esc stops selecting.
- New command: "Undo the last change", for 10 minutes.
- The Menu key opens one menu, and it stays open.

## 1.5.0 (31 Dec 2026)

**Nearby is part of Clips now.**

- **Follow the paragraph**: a new radar button at the top of the side bar. When it is on, the side bar shows the clips that fit the paragraph at your cursor, not the whole note. Move to another paragraph and the list follows.
- Under the clips: **Your notes** that fit the same paragraph, and your **Words**. Open a note to see its pieces with the shared words lit. **Insert** puts a piece in as a quote. Click a word to put it in.
- It uses the meaning model Clips already has. Nothing more is downloaded, and your vault is read only once you turn it on.
- If you used Nearby, its settings come over and the side bar starts following the paragraph. You can turn Nearby off.
- Settings: Side bar, Follow the paragraph.

## 1.4.1 (30 Dec 2026)

- When you search deeper with AI, what it found is at the top of the list, under "Found by AI". The list goes there, so you no longer hunt for it at the bottom.
- The keyboard goes to the first clip AI found, so j and k (and Sidebar Jump) start there.
- Your word matches follow under "Matching words".
- The same in the library.

## 1.4.0 (24 Dec 2026)

- Sidebar Jump drives the library: j and k stop on each clip, Enter puts it in your note, h and l fold a group, and it starts on the clip you were on.
- Sidebar Jump also steps through Gather, Tidy clips, a clip's uses, Ask's sources and What's new, and starts on your last clip in the side panel.
- Every picker's keys at the bottom read like Obsidian's quick switcher: ↑↓ to navigate, ↵ to do what it does, esc to dismiss.
- The note, folder and list pickers show their keys at the bottom too.

## 1.3.0 (24 Dec 2026)

**Clips reads the Obsi apps' analyses, ties your clips together by who and what they are about, and treats your Web Clipper highlights like the apps' own.**

Find and cite
- **Find and cite**: a new command. One search over everything you saved: your clips (from the apps and Web Clipper), your film quotes from **Reel** and your topics from **Spaced Writing**, when those plugins are on. The icon on each row says what it is.
- What you saved for this note comes first, then what the note links to (its book, film, people and ideas), then what shares its tags. With words typed, the best match wins and closeness breaks a tie. Things already in the note go last and say so.
- Enter cites it the way its own plugin does: a clip with your way, a film quote in Reel's style, a topic as a heading to write under. The other keys keep their meanings from Insert a clip and Insert a quote, and the keys at the bottom follow the row you are on.
- `#tag`, `from:`, `since:7`, `color:` and `type:quote` work for all of it.
- A highlight that is both a clip and a Reel quote shows once.
- **Gather** adds Reel quotes and topics that fit your note, and **Find more…** adds anything you saved to the outline.
- Nothing runs until you open it: each plugin lists what it already has. Each plugin works alone too.

From the web
- **Web Clipper highlights are clips like ObsiRead's.** In any note with the page's address in `source:`, each `==highlight==` is a clip, even one word, with a link that opens the page at its words. A highlight that runs through bold is one clip. `<mark>` highlights count, with their colour. The heading it is under is its place.
- Web Clipper's own list of highlights reads as web clips, not as a book.
- **Make this Web Clipper note a clip**: a command, and in the note's right-click menu. It puts the note in the Obsi apps' shape, every highlight under Highlights with its colour and link. Stars and uses stay. Undo is in the notice.
- **A new Web Clipper template** writes in the Obsi shape from the start. Settings → Web Clipper template copies it.

Colours
- **Your words for colours.** Name a colour in an Obsi app (Idea for Yellow) and Clips shows the word beside the clip's dot, in Filter and in Group by colour. Name them in Clips too: Settings → Highlight colours, or the command **Name highlight colours**.
- `color:idea` finds them. `color:` takes a colour's name and its job in the colour guide too (`color:peril`).
- **Change a clip's colour**: `p` on a clip, **Colour…** in its menu or the note's right-click menu. It writes the circle the apps write. Undo is in the notice.

Writing with clips
- **Save highlights for the note you write.** On the phone, a highlight's ⋮ in ObsiTube, ObsiRead and ObsiLearn has For: pick one of your notes (the ones you picked lately come first, the last one is one tap). Here, a clip's menu, or the right-click menu on a highlight, has **Save for a note…**. It is a tag on the highlight, `#for/My-essay`, so it syncs with the vault and the tag pane lists them.
- **Gather shows them first**, under Saved for this note, already ticked, with your note on each. Put in makes the cited outline. Once a clip is in the note it stops waiting.
- In a note with highlights saved for it, the side bar shows them first under Saved for this note, with **Gather N saved** under the title. The note's right-click menu has it too.
- **Show notes with highlights saved for them**: a new command. Every note with highlights waiting, the latest first, with how many and from how many sources. Enter opens the note and Gather, Ctrl+Enter only opens it. A renamed note's highlights still show, by the old name.
- A clip's menu says the note it is saved for (For My essay…), and **Not for My essay** takes it away. Undo is in the notice.
- **Gather highlights for this note**: the clips that fit your note, grouped by source, person or idea, tag or colour. Put in makes an outline at the cursor, each clip cited the default way.
- **Go to a person, place or idea**: search them all. Enter opens the note, Ctrl+Enter shows their clips.
- On a clip you put in your note (a quote, an embed or a link), the right-click menu and new commands open its original, open it where it was clipped, and show where else it is used.
- Quote and Quote callout end with a ↗ link to the original when the clip has no time or page: the web page at the words, the video at the second. A new field for your own ways: `{{original}}`.
- An ObsiTube time in a quote links to YouTube at that second, so it opens on a computer too.
- Search takes `from:` (a word of the source or author) and `since:7` (the last 7 days; `2w`, `3m` and `1y` work too), in the library, the side bar and Insert a clip. Your word for a colour is searched like the clip's words.

Analyses
- When ObsiTube, ObsiRead or ObsiLearn analyses something with AI, each of its clips shows what the analysis makes of it, and the people and ideas it links to. Click a name to open its note.
- A line in the side bar opens the analysis, its map, and its people and ideas.
- Open the note of a person or an idea: the side bar shows every clip about them, from every app.
- A note you write that links to a person or an idea gets their clips first.
- Filter and group the library by person or idea, or search `about:name`. `is:analysed` shows the clips with a take.
- The analysis, its map and the people notes quote the source. They are no longer read as clips.

What the apps learned
- When ObsiTube, ObsiRead or ObsiLearn analyse something, they also save what they learned as a small file in Obsi/<App>/Knowledge. Clips reads these by itself, a few at a time, and keeps up when they change. Nothing is analysed again.
- **Find and cite** lists their claims, quotes, part and section summaries, and people and ideas. Each says where it is from (Sapiens · ch. 4, Breach talk · 12:40) and cites with a link to the item's note. A video's time links to that second.
- A quote that is already one of your highlights shows once, as your clip.
- A highlight's take comes from this file when there is one, instead of from the analysis note.
- **Everything about a person, place or idea**: pick one in Find and cite, or use the new command. It lists every book, video and lesson that names them, with what each says and the quotes, ready to cite. Shift+Enter cites all of it.
- **Ask a question**: a new command, and the first row in Find and cite when you type a question. Only when AI is set up in Clips.
- Ask looks in your records first. "Who is X", "which book mentions X", "who wrote X" and "what is X about" are answered with no AI.
- Anything else sends only the 4 to 6 best snippets to AI, about 1,200 words at most, and the answer cites them by number.
- Each source has Insert. **Insert answer with sources** puts the answer and its numbered sources in your note.
- Answers are kept, so the same question costs nothing again until the item is analysed again.
- **Everything about X from the note**: right-click a name the apps know, selected or under the cursor, and pick Everything about X. With a name selected, the command goes straight to it too.
- Everything about X says how much there is (12 lines from 3 items), and marks what is already in your note.
- **Ask about this**: select a question or a phrase and right-click. Only when AI is set up.
- Ask shows the questions you asked before. One tap shows the kept answer again, with nothing sent.
- In Ask, Ctrl+Enter puts the answer and its sources in your note in one step. The keys are shown at the bottom, like the other pickers. **Copy answer** copies it with its sources.
- A source already in your note says In this note.
- When AI does not answer, Ask says where to fix it. On the phone its buttons are easier to tap.

Ties between clips
- **Related clips**: `r` on a clip, or its menu. Clips that share people, ideas or tags, best first, other sources first. No AI.
- **Clips for today**: a few clips you have not used for a while, the same all day, in the side bar when no note is open. Search `is:today`.

From the apps
- On a computer, a YouTube clip from ObsiTube opens on YouTube at the same second, a film on IMDb, and an ObsiRead clip its page.
- Film clips show their year, and episodes their season and episode.
- A `.obsi` file dropped into the vault becomes a clip note with one click.
- New command: **Save copied text as a clip**. It goes to `Obsi/Clips/Inbox.md`, with its link when the copy has one.

Names and keys
- **Insert a clip** is the new name of Put a clip in, so every insert command in Clips, Reel, Spaced Writing and Hours starts with Insert. Your hotkey stays.
- **Save the clip at the cursor for a note**, the same words as the other commands for the clip at the cursor.
- **Related clips** has the keys of Insert a clip: Shift+Enter puts all of it in, Ctrl+Enter copies.
- The keys under each picker read the same way everywhere, and say cmd on a Mac.

Fixes
- **Gather** puts its outline after the line you are on with a blank line above and below, and the cursor under it, back in your note. Ctrl+Enter puts them in, and the button waits until something is ticked.
- **Make this a clip** no longer drops the words after a highlight that is only part of a list item or quote (`- ==Key point== about why it matters`). Those lines keep their words; the highlight goes under Highlights.
- **Colour…** finds a highlight with a "=" in it (`==x = y==`). When it cannot find the clip's own marks it says so and changes nothing, instead of colouring another highlight on the line.
- Your word for a colour is not saved early by the Enter that picks a word in a Chinese, Japanese or Korean keyboard.
- Nothing is put in the frontmatter or inside a code block any more: in a note just opened, Gather, Find and cite and Insert a clip put it at the end of the note; in a code block, after it.
- **Gather** opens at once: Reel quotes and topics join when they come, and a plugin that takes longer than a second and a half is left out. It puts the outline in once, however long Ctrl+Enter is held. A clip saved for the note stops waiting once Gather puts it in, even as a plain quote.
- **Find and cite** keeps the row you moved to when more comes in, and is quicker with many clips. On the phone each row has a ⋮ with what the other keys do; Writing's rows have Open without gathering.
- Renaming a note keeps the highlights you saved for it here. **Save for a note** offers your own notes with highlights in them too, and leaves out only the notes an app or Web Clipper made. A clip's menu opens faster in a big vault.
- Right-click a highlight in its note: Star, Edit tags, For My essay… (or Save for a note…), Not for and Colour, in the same order as a clip's own menu.
- Starring, archiving or bringing back many clips in the library has Undo in the notice, and so does bringing one back. Undo puts back only the clips that changed.
- Edit tags suggests loosely, like Obsidian's search: `dpwk` finds #deep-work, the closest fit first, then the most used.
- **Gather** opens grouped the way you picked last time.

Lighter
- Starts faster: Clips reads only the notes that changed since last time.
- `main.js` is smaller: 317 KB with all of the above, was 342 KB. What's new keeps the last versions; the rest is on GitHub.


## 1.2.1 (22 Dec 2026)

**The list stays where you were.**

- After you put a clip in and go back to the side bar, the list is at the same place, also when another tab was over it. The library does the same.
- With a filter on, putting a clip in no longer changes the order of the list.
- Enter in the search box goes back to the clip you were on, not to the first one. When that clip left the list, it goes to the first one you can see.

## 1.2.0 (22 Dec 2026)

**The side bar does all the library does.**

Side bar
- **Filter, Sort and Group** are at the top of the side bar, with the same choices as the library: type, colour, used or not, starred, my note, date, tags and sources.
- **The book or film your note is about is one click away.** When the note's name or a link in it names a source, a pill like "Breach · 23" shows. Click it to see only those clips.
- With a filter on, the clips that fit your note come first. Pick another order in Sort.
- The search takes filters too, as in the library: `#movie`, `is:unused`, `type:film`.
- Right-click the name of a book or film for **Only clips from this one**.
- Filter → **For this note** and **All clips** switch between the two lists.
- The key `f` opens Filter, in the side bar and the library.

Grab a clip and go back
- **Search in side bar** brings back the side bar tab that was there before, once you put the clip in or press Escape.
- After a quote, the cursor is under a blank line, so what you type next is not part of the quote.
- **Ctrl+Enter** on a clip works. Obsidian's own hotkey took it before.

Fixed
- The side bar list keeps its place when it draws again. It went to the top before.
- In the library, the name of a group no longer covers part of the first clip as you scroll.

## 1.1.1 (20 Dec 2026)

**Clips shows the rest of the Obsi family.**

- Settings ends with Part of the Obsi family: the other Obsi apps and plugins, each with one line on what it does and a Get it button.
- The README shows the whole family and how the apps and plugins work together.

## 1.1.0 (19 Dec 2026)

**Clips reads the new notes from ObsiTube, ObsiRead and ObsiLearn.**

Notes from the Obsi apps
- A note you wrote with no highlighted words, like "- [2:05](link) the drums come in here", is a clip now. So is ObsiRead's "- note".
- Short highlights from ObsiTube, ObsiRead, ObsiLearn and Readest are kept, even one word. The shortest-clip setting is now only for marked text and quotes in your own notes.
- Movie quotes are read with their time, your note and your tags, in old notes ("— 1:23:45") and new ones.
- Films and shows have their own kind in the library, next to videos.
- Clips reads what a note is from its type, so an ObsiRead book is a book and an ObsiTube movie is a film, wherever the note is.
- Clips uses the id the app already gave a highlight (^hl-…) and never adds a second one. Links to the highlight from the app's notes now find it.
- Pictures under a quote are no longer read as your note.
- Your own paragraph after a highlight's id stays yours. It is not read as part of the clip.

Opening the original
- New setting, Open Obsi links in the app: on a phone or tablet, a YouTube video opens in ObsiTube. Off at first, since the link goes nowhere without ObsiTube.

## 1.0.0 (19 Dec 2026)

**Clips 1.0: checked from end to end, and made solid.**

Putting clips in
- Undo takes back a whole clip in one step, footnote and all.
- A clip put at the end of a note goes above the footnotes there, not under them.
- Notes with Windows line ends keep them.
- An embed or link finds its clip even after the note changed, and never puts a block id in the wrong place. After a list, table, code block or heading, the id goes on its own line, so it always works.
- When a note was written over by its app, the clip goes in as a quote, and Clips tells you why.
- Link text with brackets or a "|" no longer breaks the link.

Reading your clips
- Clips in any language: accents, Cyrillic, Greek, Arabic, Chinese, Japanese. Search finds them in their own letters. Your stars and tags carry over from before.
- Change a few words of a clip and its star, tags and archive stay with it.
- Code blocks, math and front matter with no end no longer make false clips.
- Marks inside any callout count. A quote with only some words marked gives only those words.
- Big vaults: the count waits for you to stop typing, reads in the background, and never stops Obsidian.

The part picker
- Point at the viewer and it marks that sentence without moving under you.
- Words selected with the mouse count in the list or in the viewer.
- More than 9 ways: the rest are in a **More ways** menu.

The library and side bar
- The list keeps your place when clips change.
- Search waits for a short pause in typing, so a big library stays quick.
- In select mode, a tap anywhere on a clip selects it.
- The c, o, s and u letters on a clip work only with Vim keys on, as the key list says.
- Group titles in the side bar fold with Enter, Space and the arrow keys.
- Tag ideas from AI no longer wipe what you are typing.
- Menus open in the right place in a pop-out window.

Settings and sync
- Settings changed on another device are taken at once.
- A broken settings file is kept as `data.json.bak`, and Clips starts fresh instead of failing.
- Wrong values in settings fall back to safe ones.
- Renaming a clip folder updates Settings.

AI
- At most 4 asks at once, and an ask that gets "too many" or a server error is tried again.
- An ask that takes over a minute stops.
- A model the service no longer offers says so once, with where to change it.
- OpenAI's thinking models (gpt-5, o-series) work.
- Tag ideas that failed are asked again later, not skipped for good.

## 0.15.1 (17 Dec 2026)

**The part picker shows the whole clip beside the list.**

- A viewer to the right of the sentences shows all of the clip as one text. It scrolls with you.
- The sentence you are on has a soft grey mark there. The sentences you pick are highlighted, as in a note, and a run of them reads as one highlight.
- Highlights use Obsidian 1.15's highlight colour again. Before, they showed no colour.

## 0.15.0 (17 Dec 2026)

**Pick the words you want, and the way they go in.**

- Enter on a clip opens the part picker. It shows the clip as sentences. Pick some with Space (or select words with the mouse), or pick none for all of it.
- Press Enter to put it in the default way, or a number for another way: 2 quote, 3 inline quote, 4 footnote, 5 embed, 6 link, 7 plain text. Ctrl+Enter copies it.
- A footnote puts `[^1]` in your line and the source at the end of the note. The number counts on from the footnotes already there.
- Part of a clip goes in as a quote with a link to the whole highlight. Obsidian can only embed a whole block.
- Every way is a template you can change in Settings → Putting clips in. Add, remove and reorder ways, and see a preview with one of your clips.
- **Link text** sets how links to a book read, for example with the page number.
- The side bar looks like Obsidian's Search: no buttons on a clip. Click a clip to open the picker. Right-click has the rest.
- **Clip from the web**: a template for Obsidian Web Clipper. Settings → Web Clipper template copies it. Your highlights on a page go to Obsi/Web, one clip each, and your note under a highlight shows on the clip.

## 0.14.0 (13 Dec 2026)

**Clips reads the few words that head a context.**

- The Obsi apps now head each context with a few words, like "Winston breaks up with Julia". Clips keeps them as the first sentence of the context, so search finds them and the card shows them.

## 0.13.0 (12 Dec 2026)

**Clips reads the context the Obsi apps write, and finds clips by it.**

- ObsiRead, ObsiTube and ObsiLearn can add a context under a highlight, written by AI. Clips now keeps it apart from your own note. Before, a context box hid your note and tags from Clips.
- Search, meaning search and "Search deeper with AI" look at the context too. A short quote is now found by the names and the topic around it.
- A card shows the context in small grey text under your note.

## 0.12.0 (11 Dec 2026)

**The library fills the page with cards, like a Bases cards view.**

![The library as cards](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/main/docs/media/library-cards.png)

- Clips fill the page in columns. Each card shows its source and how often you used it, each as a small grey name over its value, as Bases cards show properties. **Text only** stays one plain list.
- Search results look the same, with the found words marked.
- Filter is one menu, like Obsidian's own: type, colour, used, saved, your note, date, tags and sources.
- The buttons on a card are plain icons, with no box.
- In the quick clip search, the found words are bold, as in Obsidian's quick switcher.
- In the side bar, `Enter` on a clip shows all of it. `Ctrl+Enter` puts it in your note.
- On a phone, the library toolbar shows its buttons and the clip count.
- Review is gone. The Spaced Writing plugin does this now.
- For developers: `tools/tune` tests "Search deeper with AI" on your own clips with your own key, and finds the best settings.

## 0.11.0 (11 Dec 2026)

**The library looks like Obsidian's own Bases view.**

![The library with Obsidian's toolbar and cards](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/main/docs/media/library-native.png)

- One slim toolbar, as in a Bases view: the clip count and Review on the left; Sort, Group, Filter and More on the right, as plain buttons with no boxes. A number after Filter and Review shows how many.
- Click the clip count to show all, used or not-used clips, or the ones used this week.
- The search row sits under the toolbar, with the number of matches at its right.
- Cards have a thin edge, as Bases cards do. The colour of a clip is a dot before its source, as in the side bar.
- Groups are headed as Bases heads them ("source  Letters from a Stoic"). Filters in use are Obsidian's own pills.

## 0.10.0 (11 Dec 2026)

**Every side bar list is grouped like Obsidian's Search.**

![Clips for this note, grouped by book](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/main/docs/media/side-bar-note.png)

- **For this note**: the clips that fit sit under their book or video, the best one first. **Used in this note** is a group of its own at the top, folded or open as set in Settings.
- **Clips in this note** (a book's clip note): under each chapter, in book order. A note with no chapters shows them all under the book's name.
- Fold a group with its arrow, or with `h`, `zM` and `zR` in Sidebar Jump. `}` and `{` jump from group to group.

## 0.9.9 (10 Dec 2026)

**Folding a book in side bar search keeps your place.**

- Folding a group with its arrow (or `h` in Sidebar Jump) now folds it in place, as Obsidian's Search does. The list no longer draws itself again, so the keyboard cursor stays on the group.
- With Sidebar Jump 1.6.5: `gg` and `G` go to the first and last clip, `}` and `{` jump over a whole book to the next one, and `zM` and `zR` fold and unfold every book.

## 0.9.8 (10 Dec 2026)

**Search in the side bar looks like Obsidian's Search, and shows the part of a clip that matches.**

![Search in the Clips side bar, grouped like Obsidian's Search](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/main/docs/media/side-bar-search.png)

- Results are grouped under their book or video, with an arrow to fold a group and a count, as Obsidian's Search groups by note. "4 clips" sits under the search box, and the matched words have Obsidian's own highlight.
- A long clip starts at the part that matches, with "…" before it. A clip found by meaning or by AI starts at the first of your search words, or of AI's words for it. Click it to see all of it.
- With Sidebar Jump 1.6.3, `j` and `k` move through the groups and clips, `l` and `h` move along a clip's buttons, and `Enter` uses the one you are on.

## 0.9.7 (10 Dec 2026)

**The side bar has a row of buttons at the top, as above the file list.**

![The Clips side bar with its row of buttons](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/main/docs/media/side-bar-top.png)

- The buttons: Search deeper with AI, Put a clip in, Review, Open library, and Card look (Calm, Detailed or Text only). The AI button shows only when AI is set up.
- A clip's marker colour is now a small dot under its text, not a bar at its side.

## 0.9.6 (10 Dec 2026)

**Search deeper reads the clips close in meaning too. The side bar looks like Obsidian.**

![The Clips side bar in Obsidian's own look](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/main/docs/media/side-bar-native.png)

- Search deeper used to skip the clips shown under "Close in meaning". The best clip could sit far down that list, and AI never looked at it. Now AI reads them too, and its finds come first, right under the word matches.
- The side bar now uses Obsidian's own look: its search box, and rows like the file list instead of boxes. A row lights up when you point at it or move to it with the keys.

## 0.9.5 (6 Dec 2026)

**Search deeper finds clips that say it in other words.**

- A long clip used to show AI only its first line. Now AI sees the part of the clip that is about your search. A search for "gullible" now finds a quote that says "deceived" halfway through.
- When AI finds nothing, or part of the ask fails, the answer is not kept. Search again and AI looks again.

## 0.9.4 (5 Dec 2026)

**ObsiRead book quotes show their chapter.**

- A quote from a book in ObsiRead now shows its chapter beside the book name, the same as a Readest quote. A clip you put in a note shows it too.
- It needs ObsiRead 0.21.8 or newer, which writes the chapter on each book quote.

## 0.9.3 (25 Nov 2026)

**Search deeper with AI reads every clip.**

![Search deeper with AI: only clear fits, best first](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.9.3/docs/media/search-deeper-every.png)

- Before, AI saw only 60 clips that this device picked. In a big library, the right clip was often not one of them.
- Now AI skims every clip, then reads the ones that may fit and scores each one. Only clear fits show, best first.
- Fewer clips that only share a word with your search.
- Your own note on a clip helps AI find it.
- About 35 tokens a clip, so about 25,000 tokens a search for 700 clips. The same search again costs nothing.
- To use fewer tokens: **Settings → AI → Search deeper reads → Likely clips**.

## 0.9.2 (25 Nov 2026)

**Search deeper with AI finds much more, and Enter can start it.**

![Enter in search: AI's finds, with no scrolling](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.9.2/docs/media/search-deeper-enter.png)

- AI now looks for the topic behind your search, not only its words. "Who should be in charge at home" finds quotes about husbands, wives and who rules, for it and against it.
- AI reads more of your clips. A small library goes to AI whole. The best fits come first.
- In a test with 68 book quotes and 12 searches, AI found 78% of the right clips. Before, it found 39%.
- New setting: **Enter searches deeper** (Settings → AI). Press Enter in a search, and the list moves to what AI finds. No scrolling.
- New command: **Search deeper with AI**. Give it any key in Settings → Hotkeys.
- About 1,500 tokens for each 30 clips. The same search again costs nothing.

## 0.9.1 (22 Nov 2026)

**Search deeper with AI finds the right clips.**

![Search deeper with AI under the results](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.9.1/docs/media/search-deeper-more.png)

- AI now reads your likely clips and keeps only the ones that fit. Before, AI only gave other words, so clips that shared a word showed up too.
- Search the way you remember it, even if you remember it wrong: "a philosopher said to marry around 30" finds Aristotle's quote about marrying at thirty-seven.
- AI sees where each clip is from, so "a philosopher" or a book name helps.
- About 1,500 tokens for each search. The same search again costs nothing.
- The count under Search now counts every clip shown.

## 0.9.0 (22 Nov 2026)

**Vim keys.** Use Clips without the mouse.

![The list of keys](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.9.0/docs/media/keys.png)

- In the side bar and the library: `j` `k` move, `gg` `G` go to the first and last clip, `Ctrl+d` `Ctrl+u` move 5.
- On a clip: `Enter` puts it in, `y` copies, `m` opens the menu, `Space` shows all of it.
- `n` shows more. `d` searches deeper with AI. `/` searches. `Esc` goes back to your note.
- In search, `Enter` or `Esc` goes to the first clip.
- `?` shows every key. Turn the letters off in **Settings → Keys**.
- The cursor stays on your clip when the list changes, for example after you star it.

## 0.8.3 (22 Nov 2026)

**Search deeper with AI, under any search.**

![Search deeper with AI under the results](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.8.3/docs/media/search-deeper-more.png)

- **Search deeper with AI** now shows under the results too, not only when nothing is found. In the side bar and the library.
- AI's finds show after your results, under **Found by AI**, with no repeats.
- AI is still asked only when you press it.

## 0.8.2 (22 Nov 2026)

**Search deeper with AI.**

![An empty search offers Search deeper with AI](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.8.2/docs/media/search-deeper.png)

- When nothing matches and nothing is close in meaning, press **Search deeper with AI**. It shows in the side bar and the library when AI is set up.
- AI gives other words for your search. Clips finds your clips with those words, and with meaning search too.
- AI is asked only when you press the button.

## 0.8.1 (22 Nov 2026)

**Meaning search is lighter.**

![A search for "a good life" finds clips close in meaning](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.8.1/docs/media/meaning-search.png)

- **Half the size.** The model downloads 15 MB once and keeps 4 MB. The top results are almost the same.
- **Nothing loads until you need it.** The model loads the first time you search or the side bar needs it. A phone gets it then too.
- **Less memory.** Each clip's meaning takes 128 bytes.
- **Off frees the memory at once.** A model from 0.8.0 is deleted by itself.

## 0.8.0 (22 Nov 2026)

**Meaning search, with no AI app.**

![A search for "a good life" finds clips close in meaning](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.8.0/docs/media/meaning-search.png)

- **Find clips by meaning on this device.** A search for "terrified" also finds a clip about fear. No AI app, no key, no cost. Ollama does not have to run.
- **Get it once.** Press **Find by meaning** on an empty search, or **Settings → Clips → Meaning search → Get the meaning model**. It downloads 30 MB once and keeps 8 MB.
- **In search and in the side bar.** Clips close in meaning show under the matches. **For this note** also lists clips close in meaning. AI is not asked when meaning search is on.
- **New clips are found by meaning at once.**
- **Your phone too.** A phone or computer that syncs your settings gets the model by itself. Turn off **Get it on other devices** to stop that.
- **Everything is a setting**: in search, in the side bar, and how close (Close, Some or Loose).

## 0.7.0 (22 Nov 2026)

**Set it up your way.**

![The Side bar settings](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.7.0/docs/media/settings-sidebar.png)

- **Show more shows all the rest.** Or pick **A few more** in **Settings → Clips → Side bar**.
- **Find clips again**: when you pause typing, as you type, or only when you open another note.
- **Clips used in this note**: folded, open or hidden.
- **Clips for drawings**: off by default, on if you want them.
- **Library look**: Full, Compact or Text only, in **Settings → Clips → Library**.
- **Hide clip ids in the editor**: on by default, in **Putting clips in**.
- **Sort the side bar** with AI is now its own switch, in **AI**.

## 0.6.0 (22 Nov 2026)

**Pick the side bar's look.**

![Calm, Detailed and Text only](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.6.0/docs/media/sidebar-looks.png)

- **Three looks** in **Settings → Clips → Side bar → Look**. Calm: two lines and the source. Detailed: more text, how often it is used, and why it fits. Text only: just the words.
- **Clips at first**: how many clips show before Show more, from 3 to 20.

## 0.5.0 (22 Nov 2026)

**A calm side bar.**

![The calm side bar](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.5.0/docs/media/quiet-sidebar.png)

- **Only the 5 best clips** for your note. **Show 5 more** gives more.
- **Each clip is two lines** and one small source line. Its buttons show when you point at it, or tap it on a phone.
- **It does not change while you type.** It updates when you stop for a few seconds, or open another note.
- **No clips for drawings.** Search still works there.

## 0.4.0 (22 Nov 2026)

**Find by meaning when nothing matches.**

![An empty search offers Find by meaning](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.4.0/docs/media/find-by-meaning.png)

- **Find by meaning.** When a search in the side bar or the library finds nothing, press **Find by meaning**. AI looks for clips that mean the same thing in other words. Without AI, the button sets it up.
- **Search in side bar.** This command puts the cursor in the side bar's search, even while you write in a note. Escape goes back to your note. It replaces Show for this note.
- **Whole vault works everywhere.** With no folders, the library and side bar showed "No clip folders yet". They now show your clips.

## 0.3.0 (22 Nov 2026)

**No folders needed.**

![Setup asks where your clips are](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.3.0/docs/media/setup-scope.png)

- **Use your whole vault.** Every note with highlights counts, wherever it is. Choose it in setup, or in **Settings → Clips → Where clips are**. You can still pick folders instead.
- **A clip you put in as a quote is a use**, never a second copy of the clip.

## 0.2.0 (22 Nov 2026)

**AI on your own device, and four strong commands.**

**New name: Clips.** It was Obsi Clips. The new plugin id is `clips`.

![Set up AI finds the models on this computer](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.2.0/docs/media/ai-setup.png)

- **Set up AI in one window.** It finds the models on this computer by itself: Ollama, LM Studio, Jan, GPT4All and llama.cpp. Press Use. Each choice is tested before it is saved.
- **Use the AI model in an Obsi app on your phone.** On Android, link to ObsiTube, ObsiRead, ObsiLearn or Obsi Bible. The app asks you first. Nothing leaves the phone.
- **Many more services.** OpenRouter, Anthropic, OpenAI, Google Gemini, Groq, Mistral, DeepSeek and xAI. **Pick** shows the service's own models, small and fast first, with prices.
- **A model on another computer in your home.** Type its address and press Look.
- **Safer keys.** A key is sent only over https or to this device. Remove AI from this device deletes it.
- **Four commands.** Put a clip in, Open library, Show for this note, Review. In the command list each one starts with "Clips:". Each one does more: with text selected, Put a clip in finds clips like it and puts the clip after your text. With no search, the clips that fit your note come first.
- **Review never stops early.** When today's clips are done, Review gives you a few more.
- Thinking models in Ollama, like qwen3, now answer instead of thinking until they run out of words.

## 0.1.0 (21 Nov 2026)

**The first version.** Clips reads the highlights in your clip folders: ObsiTube, ObsiRead, ObsiLearn, Obsi Bible, Readest, the Web Clipper and any ==marked== text.

![The library with Clips for this note in the side bar](https://raw.githubusercontent.com/Virus7976/Obsi-Clips/0.1.0/docs/media/library.png)

- **Clips for this note.** A side bar shows the clips that fit the note you are writing. Tap to put one in, or drag it in.
- **Times used.** Each clip shows how often it is used and where. Clip notes show "Used 3×" after each used clip.
- **The library.** Every clip in one place. Search, sort, reverse, filter by type, colour, use, tag, source or date, and group.
- **Review.** A few clips you have not used yet, each day. Put one in a note, keep it for later, star it or archive it.
- **Tidy.** Find clips saved twice, near copies, clips with no tags and broken clip links.
- **Optional AI.** Finds clips close in meaning and suggests tags. Off until you set it up.
