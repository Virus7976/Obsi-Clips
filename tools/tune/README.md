# Tune "Search deeper with AI"

This tool tests the plugin's real AI search on your own clips, with your own AI key.
It tries one change at a time, keeps a change only when it beats the normal noise, and writes a report.

## What you need

In `%USERPROFILE%\.clips-tune\`:

- `clips.json`: your clips, a list of `{ id, text, source, note, tags, kind }`.
- `cases.json`: test searches, `{ "cases": [{ "q": "what you would type", "find": ["clip id", ...] }] }`.
  Write each search the way you half-remember a quote, not with its exact words.

These files hold your own words. They stay on your computer. Never commit them.

## Run it

From the repo folder:

```powershell
powershell -ExecutionPolicy Bypass -File tools\tune\tune.ps1
```

It asks:

1. DeepSeek or OpenRouter.
2. Your key. The screen shows stars. You can keep it locked to your Windows account for next time.
3. The most money to spend. It stops when it gets there.

Other options: `-Model name`, `-Repeats 1` (cheaper, less sure), `-Compare "model-a,model-b"` (try other models
with the best setup), `-ForgetKey` (type a new key).

## The key

- Only `tune.ps1` touches it. It gives it to the tuner process and wipes it after.
- A saved key is in `.clips-tune\<service>.key`, encrypted with Windows DPAPI for your user only.
- The cache in `.clips-tune\cache` keeps the answers, not the key. A second run of the same setup is free.

## What you get

- `report-<date>.md`: every setup tried, how many right clips it found, how near the top, wrong clips, tokens,
  cost and time; then each test search with the best setup.
- `recommend.json`: the best `TUNE` numbers and prompts. They go into `src/ai.ts`.

Meaning search on the device is not part of this test: it only tests the AI service.
