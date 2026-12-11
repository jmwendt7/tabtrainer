# Tab Trainer

Phone-first static tab practice app (metronome + pasted tabs). Serve the folder, e.g. via GitHub Pages.

- Install the Songsterr bookmarklet from `install.html`, open a song on Songsterr, and select a pitched track. Allow pop-ups and open the new Tab Trainer tab. The bookmarklet fetches Songsterr's unofficial track data in your browser and sends it directly to the app; no proxy or account is used. Import only material you are permitted to use. Songsterr may change or block access, including through browser CORS or page security policies.
- Imported tracks show frets and play synthesized pitches alongside the metronome. Select bars to practice or loop them; tempo changes in the source are scaled by the BPM control. Saved tracks use browser local storage and may exceed its quota. ASCII tabs still use metronome-only playback because their note timing is not reliably encoded.
- Written rhythms, rests, chords, ties, multiple voices, tuning, meter and tempo changes are supported. Repeats play in written order; swing, grace notes, drums and performance effects are not reproduced. Warnings are shown on import. The display is a compact fret guide, not complete rhythmic notation.
- `spike.html` – T0 bookmarklet/CSP test
- `node parser.test.mjs && node store.test.mjs && node score.test.mjs && node bookmarklet.test.mjs` – tests
