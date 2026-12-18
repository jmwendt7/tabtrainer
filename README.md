# Tab Trainer

Phone-first static tab practice app (metronome + pasted tabs). Serve the folder, e.g. via GitHub Pages.

- `spike.html` – T0 bookmarklet/CSP test
- `node parser.test.mjs` – parser tests

## Find a lyric in a video

1. Use **YT** to save an official or backing video, then select that source.
2. Select **Lyrics** and choose **Find captions**. The video search text is used as the phrase initially; edit it if necessary.
3. Choose a caption language if needed, then select a timestamp to listen.
4. Stop the preview and press Play to return to your selected section.

The preview does not change your section or video offsets. Caption text and cue times are approximate. Listen to confirm the passage before adjusting the section or offset.

The app requests caption lists and WebVTT from public Invidious instances. The video ID is sent to those services. Captions may be absent, inaccurate, unavailable in your language, or blocked by the service, browser, or network. Service failures do not mean the video has no captions. Manual section and offset controls remain available.

Run all tests with `for f in *.test.mjs; do node "$f"; done`.
