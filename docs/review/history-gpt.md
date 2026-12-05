# Your previous reviews (GPT 6.2 Sol)

## Round 1 — overall 0.77
Sub-scores: hierarchy 0.76 · typography 0.85 · layout 0.79 · wording 0.66 · phone 0.68 · desktop 0.86 · palette 0.94 · data clarity 0.66 · demo quality 0.75

Issues you raised:
1. Demo overstates what the crown measured ("Tooth connected · 82%", "alcohol sensor confirms beer", brushing advice); modelled readings only disclosed in footer.
2. Food recognition mixes the answer, the guess and the score ("Grilled salmon" in player, Salmon and Pizza both 19%, "22% match so far").
3. On phones, food recognition sits below two charts and eight tiles; no reachable pause/seek while scrolling.
4. Opening state is a page of blanks (empty bars, empty timeline tracks, tall empty bite log).
5. Timeline tap-to-read vs click-to-seek conflict on touch; too many tracks on phones.
6. Contradictory measurements: 55 N live vs 41 in timeline (recent peak vs sample); "Salt" used for both sodium intake and mouth concentration.
7. Bite log hides older entries in a nested scroller; clipped last row.
8. Numbers/units break awkwardly in narrow cards ("1,894 mg" split, units alone on a line, "150 g (150 g)").

Changes made after round 1 (by the designer): provenance line under the player ("Real chewing recordings · sensor readings modelled for this demo") and a "Replay mode" chip instead of "Tooth connected · 82%"; softer wording ("points to", "dentists suggest"); food recognition now accumulates evidence across bites with a confidence label and uses the eaten food's name; recognition card sits right under the player on phones, with a sticky mini-player once the main player scrolls away; idle states explain themselves and the meal report waits for the end ("Skip to the end"); timeline uses a readout row: mouse hover inspects and click jumps, touch tap pins a reading with a "Jump here" button; phones show 4 core tracks + "Show all"; one shared bite-force value; "Sodium" for intake, Saltiness/Sweetness for mouth readings; bite log shows 5 + "Show all"; units no longer wrap; portion shown once.

## Round 2 — overall 0.83
Sub-scores: hierarchy 0.85 · typography 0.87 · layout 0.83 · wording 0.75 · phone 0.79 · desktop 0.89 · palette 0.95 · data clarity 0.76 · demo quality 0.81

Issues you raised:
1. Food recognition overstates the model: guesses renamed to the menu item (same Beverage class shown as Cola or Lager); percentages not labelled as model scores.
2. Simulated readings still sound live ("Detected", intro "in real time", brushing advice from simulated pH).
3. Phone meal picker hides Game night off-screen at 390 px.
4. Meal report easy to miss when playback ends; needs a "View meal report" link plus a separate replay control.
5. Sticky mini-player has no seek; timeline "Jump here" button recreated each frame; no keyboard inspection on the chart.
6. Opening timeline fills a desktop viewport with empty tracks.
7. Timeline bite-force trace uses a different calculation (raw samples) from the readout (rolling 0.5 s peak).

Changes made after round 2 (by the designer): food recognition shows the sound model's own class names under a "Sounds like / score" header, with "Food in this replay" for the actual item; intro says "concept" and "replays three recorded meals"; a "Mouth readings · chemistry is modelled" label sits above the tiles; alcohol reads "Present"; report pH insight is phrased as total time below pH 5.5 with general advice; phone meal picker is a 3-up row with the selected meal's description below; finished player has a replay icon and a "View meal report" button; sticky mini-player bar is now a draggable seek control with elapsed time; timeline readout is stable (the Jump button no longer re-renders), and the chart is keyboard-focusable (arrows inspect, Enter jumps, Esc clears); before play the timeline is a compact food-plan preview; the bite-force trace plots the same 0.5 s rolling peak as the readout. Also: protein/fiber are goals ("✓ met") while fat/sugar/sodium are limits; each food keeps a fixed colour across meals; mouth temperature model is clamped to a plausible range; food cards show "N of M bites eaten"; the report placeholder shows a "so far" summary.

## Round 3 — overall 0.85
Sub-scores: hierarchy 0.87 · typography 0.87 · layout 0.86 · wording 0.77 · phone 0.83 · desktop 0.90 · palette 0.95 · data clarity 0.77 · demo quality 0.84

Issues you raised:
1. Recorded vs generated still blurred ("three recorded meals" though meals are assembled from clips; player says acidity/sugar "point to cola").
2. The 50 g daily value applies to added sugars, not total sugars; the % and "limit" wording are wrong.
3. Recognition presents a curated success case as typical (correct clips only, "High confidence", "gets surer with every bite").
4. Touch taps ahead of the playhead pin the current time; taps on the opening preview do nothing.
5. Sticky player on phone: elapsed time hidden, 14 px seek strip with no handle, no report shortcut when finished.
6. Live Signal force trace is instantaneous while its headline and the timeline use a 0.5 s rolling peak.
7. "Time eating" counts pauses; "Below pH 5.5" in the preview needs the modelled caveat.
8. Light-mode small action text (primary blue) is ~3.8:1 on light cards.

Changes made after round 3 (by the designer): intro says "three example meals built from real chewing recordings"; the provenance line under the player says "Real chewing sounds · portions, bite force and mouth chemistry are estimates for this demo"; the "points to cola/beer" inference text is removed from the player; nutrition shows "Sugars … total" with no daily-value percentage or limit, the note explains why, and the report's sugar line is informational (grams and teaspoons, natural + added); food recognition is labelled "Example model scores", with a note under it: "This demo uses clips the model got right. On new recordings it names the right food first 54% of the time after 8 bites"; How it works says accuracy rises on average with more bites; touch taps ahead of the playhead show that timestamp with "Jump here" ("has not played yet"), and taps on the opening preview jump there; the sticky mini-player has a 24 px seek area with a visible handle, keeps elapsed time on phones and shows a "Report" button when the meal ends; the Live Signal force trace now plots the same 0.5 s peak series as its headline and the timeline; "Elapsed meal time" and "Below pH 5.5 (modelled)" in the report preview; small action text in light mode uses the deep blue (#0670A8). Also: Saltiness/Sweetness timeline tracks use word levels instead of mmol/L; nutrition title becomes "Nutrition total" at the end; light-mode over-limit bars are lemon with a dark outline; foods grid fills the row.

## Round 4 — overall 0.88
Sub-scores: hierarchy 0.89 · typography 0.88 · layout 0.87 · wording 0.85 · phone 0.86 · desktop 0.91 · palette 0.95 · data clarity 0.82 · demo quality 0.89

Issues you raised:
1. Sugars bar still fills against the 50 g added-sugars value although the text says there is no daily value.
2. Recognition implies more independence than shown ("High confidence" outweighs the curated-clips note; USDA lookup uses the known menu).
3. Finished report drops the "modelled" label on pH and states force as fact.
4. On phones, after pressing Play the main feedback (guess, waveform) is below the fold.
5. Opening timeline announces arrow keys/Enter but they do nothing before playback.
6. Phone food cards: kcal lacks "whole portion" context (hint hidden); "sips eaten" should be "logged".
7. Initial theme follows the OS instead of the dark default; step numerals in light mode ~3.3:1.

Changes made after round 4 (by the designer): square-edged panels and sub-panels (no rounded cards, per the product owner), with a divider line under every panel heading; the sugars row is "Total sugars" with grams only and no bar; the recognition pill reads "High/Medium/Low score", and the subtitle says "selected clips, grouped by the known menu"; How it works says "In this replay the menu is known"; the finished report marks pH findings "(modelled)" and describes force as "about … N on average, estimated"; the player line shows the current top guess during playback ("Chewing · bite 4 of 5 · sounds like Chips · 74%"), and on phones Live signal (waveform) now comes straight after the player; the opening timeline says "click or tap the plan to jump in", and Right arrow or Enter there starts at 0:05; food cards show "153 kcal per whole portion" on all screen sizes and "N of M bites logged"; dark is the default theme on first visit and the visitor's choice is remembered; step numerals use the darker link blue in light mode. Also: Saltiness/Sweetness level lines labelled in full; bite-force readout shows "now · bite peak"; chewing pace shows a typical range; class "Beverage" renamed "Drink".

## Round 5 — overall 0.90
Sub-scores: hierarchy 0.89 · typography 0.89 · layout 0.89 · wording 0.88 · phone 0.87 · desktop 0.92 · palette 0.98 · data clarity 0.86 · demo quality 0.91

Issues you raised:
1. Phone: waveform still below the first viewport; inline guess disappears between bites.
2. Player's "sounds like Salmon · 61%" reads like live confidence; known-menu note is far away.
3. Sodium alert thresholds differ between Nutrition (100%) and Meal report (35%).
4. Chewing pace verdict misleading during pauses and at the end ("3/min · slow").
5. Timeline inspection loses the pH threshold note on phones; values only inside the SVG; preview keyboard label outdated.
6. Desktop: tiles stretch and push the timeline down.
7. Meal picker has tab semantics without arrow-key navigation.

Changes made after round 5 (by the designer): phone intro is shorter and the phone player puts elapsed time, speed and mute on one row, so the waveform now starts inside the first 390×844 viewport; the player line shows "model guess Chips 74%" during a bite and "last guess …" between bites; the recognition subtitle reads "Example scores from N bites · selected clips · 12 foods known", with full details behind an "About these scores" disclosure; the report's sodium line is an alert only at or over 100% of the daily limit, otherwise an informational line; chewing pace shows "–" when not chewing, and at the end of the meal the tiles switch to meal summaries ("average while chewing", "lowest this meal", etc.); tiles are no longer stretched; the timeline's aria-label matches the preview vs inspection modes; the meal picker supports arrow keys with roving tabindex and aria-controls. Also: bite force shows "– resting" below 5 N; the recognition card lists each food's final guess at the end; chart text is at least 12 px.

## Round 6 — overall 0.91
Sub-scores: hierarchy 0.91 · typography 0.90 · layout 0.91 · wording 0.88 · phone 0.90 · desktop 0.93 · palette 0.98 · data clarity 0.86 · demo quality 0.92

Issues you raised:
1. Recognition still reads like live confidence ("Strong match", 100% at the end; caveat hidden in finished state).
2. Phone timeline inspection loses the pH key; inspected values only inside the SVG.
3. Chewing pace still shows a verdict during gaps between bites.
4. Finished signal panel mixes time ranges ("last 10 seconds" vs "meal peak").
5. Start screen tiles show baseline values that look like readings.
6. "View meal report" scrolls without moving keyboard focus.
