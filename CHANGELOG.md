# Changelog

## 2.59.0: Track Your Lifts

Chris, 2026-12-26: "The your lifts section needs to be changed to 'Track Your Lifts' and just be a clickable button. It should include how they've progressed over time with each lift, PRs, etc."

- The Workout tab's list of lifts is one button. It opens a page with the lifts, PRs and new PRs in the last 30 days, the latest three PRs, and every lift with its gain, line, best and PR count.
- Warm-up and cardio sit apart and count as neither lifts nor PRs.
- A lift's own page lists its PRs, each with what it added. Back returns to the same place on the list.
- Dates and sets no longer break in the middle.

## 2.58.2: A technique named in the title counts

Chris, 2026-12-22: "Yes, fix it".

- `programToFailure` also reads the program's name and series, so "Oxford Drop Sets" or "Alternating Rest-Pause" goes to failure even when its lines do not say so. Seven library programs move.
- The app itself does not change.

## 2.58.1: The failure rule, option C

Chris, 2026-12-22: "C. The Brofessor still advises the way the rule is written. But if a client is not a beginner and wants to program those techniques we can."

- `programFit` still says a program that goes to failure does not fit a beginner.
- Over 45 or in a deficit, it now fits, with a line in a new `ask` list, and ranks below a program that never goes to failure.
- The app itself does not change.

## 2.58.0: Program labels and the fit to a client

Chris, 2026-12-22: "organize them in a manner that makes sense so we can easily choose the best options for clients."

- A program carries labels: equipment, level, goal, program or single workout, and series and part.
- `programToFailure` reads from the sets and notes whether a program goes to failure.
- `programNeeds` and `programFit` read the questionnaire (equipment, days, experience, age, cutting) and say why a program fits or does not.
- The app itself does not change.

## 2.57.1: The Sounds line mentions the clicks

Chris, 2026-12-19: "Change the line to mention the clicks".

- The Sounds line in Profile mentions the soft click on every press.

## 2.57.0: Progress on every lift, and every press answers

Chris, 2026-12-18: "Build it"; "make sure the haptics, animation, and sound works on every button and item you can press"; "Add it to the rest of the app".

- Each lift has its own progress page: the best weight and reps, what changed since the first time, a chart of every session you can slide a finger along, and every set by date. It opens from "Your lifts" on the Workout tab and from "See progress" on a lift.
- Every press in the app buzzes, moves and makes a soft click (`pressSound`, `Sound.tap`), unless what it does makes a sound of its own. It rises for more and falls for less, and the Sounds setting turns it off.
- Links, the boxes a client fills in, the progress chart, a swipe that turns a page and a tap beside a sheet answer too.
- The workout and progress pages slide in, a logged set lands, a changed number bumps and the rest clock rises. Reduce Motion turns all of it off.

## 2.56.0: What to lift today

Chris, 2026-12-18: "Keep building." Methods section 4, "Progression inside the range"; on week 3: "going by reps".

- Each lift opens with today's target, worked out from the last session (`BeastCore.liftTarget`): one more rep a set until every work set is at the top of its range, then 5 lbs more for the upper body or 10 lbs for the lower, from the bottom. A pair of dumbbells goes up 5 lbs on each, an assisted machine gives 5 lbs less help, and after more than 14 days away it is last time's numbers again.
- The weight opens on the target; the reps open on what was done last time, so a tap that changes nothing claims no progress.
- A finished lift with every set at the top says what comes next time. A first time says how to find a weight.
- Week-by-week words on a lift show on the workout screen, and lead over the target.
- On an assisted machine less help is the better set, so more help is never a PR.

## 2.55.0: Workouts logged set by set, a PR call and a quicker count

Chris, 2026-12-18: "I want to make the exercise tracking much more robust." "The methods say 3 min between the work sets. Or they should." "The point counter takes too long."

- Start workout on the Workout tab goes through the warm-up, each exercise and the core sets in order. Each work set is logged on its own, starting from last time's numbers (`state.setLog`, beside the log). The plan's last work set ticks the exercise.
- Rest is 3 minutes between work sets, ending with three beeps and a boxing bell. A locked phone gets a notification with the same bell (`rest-bell.wav`).
- The Workout tab lists core sets between the exercises, as Today does.
- A new best on a lift is The Brofessor saying "That's a PR Broseph!! Well Done!!" with his picture.
- The point count finishes a tick in under a second: fast at the start, one at a time for the last 15.

## 2.54.1: The slot machine changes tone down the day

Chris, 2026-12-18: "I want to change the tone as you go down the different tabs. I like the slot machine noise but it gets repetitive."

- Each section of the day has its own key, lowest at the top and highest at the bottom (`slotTone`).
- Each tick in a section plays the next of four tunes.
- The section power-up, "Completed on time" and a meal ticked on the Food tab use the section's key.

## 2.54.0: Points times ten, counted up by a slot machine

Chris, 2026-12-18: "I want to multiply all the points by 10. So what earned you 10 earns you 100 etc. when points are earned I want the same effects as now but I want the count to go up by 1 and sound like a slot machine. Really gamify it."

- An item is worth 100 points, 200 on time, and a perfect day 100 for each key item. Ranks, setup and goal steps went up with them, so no one's rank or bar moves.
- A plan saved on a phone is converted once, as it loads (`scaleSavedPoints`, marked `pointsScale`). Statuses and reports carry `scale: 10`; one without it comes from an older app and is multiplied where it is read.
- Today's total, the floating numbers and the perfect day count up by ones, sixty a second. With more than 200 still to come the count runs faster and slows to ones at the end.
- `Sound.slot` plays for as long as the count runs. Reels with the total drop in at the top when the Today card is off the screen.
- Food that ticks a meal, and "Completed on time", now show and sound the points they earn.
- The Sounds switch covers the slot machine. With reduced motion nothing counts and the sound is short.

## 2.53.10: This week leaves Today for the points page and the Food tab

Chris, 2026-12-17, with a screenshot: "The week fold down. Is not good at the bottom of the today tab. We should remove it and put the info elsewhere. Put the points in the points info when you press it and put the meals in the food tab some where."

- Today ends with the scoring line and Send my day. The This week fold-down, its card for older weeks and the wide-screen grid of every item are gone.
- The points page has a new row, "Done this week". That and the full days count only ticks made on the day, as the day strip does. Points still count every tick. The streak flame opens this page.
- The Food tab has a Weekly Meals card under the day's meals: "See the meals" and "Generate weekly grocery list". Each has a This week / Next week switch.
- Rule change: the Weekly Meals heading rule is replaced by "Today has no week section; the week's score is on the score page and its meals are on the Food tab". The light-theme rule expects one ring, since the other left with the fold-down.

## 2.53.9: Today's row buttons line up under the item's name

Chris, 2026-12-17, with a screenshot: "The formatting is off on the today tab in the workout section."

- A late lift shows "Completed on time" and "Log what you did". They did not fit side by side, and the second one's 8px margin put it at the card's left edge, under the tick, when it wrapped.
- `itemCard` now puts every button on a row in one wrapping `.logrow`, 58px in, level with the name. What a button opens (the set boxes, the swaps) sits under the group at the same indent.
- Tests: a late lift keeps its buttons in one group and never offers food. The `trainingAhead` core test pins `addedAt`; without it the sample items counted as added today and the test failed from 2026-12-17 on.

## 2.53.8: The goal in its own card, and a Your Goals page

Chris, 2026-12-15: "The goals section needs to be bigger or removed", then "When you press the goal it should bring up something relevant to the goals."

- **Today**: the first open goal left the foot of the score card for a card of its own under it (`goalCard`), built like Today's Meals: GOAL and "+N more" on top, the goal in 30px display capitals below.
- **Your Goals page** (`openGoals`): Start, Now and Goal weight in stat squares (first weigh-in, latest weigh-in, the intake's goal weight), a progress bar that works for gaining or losing, "N lbs to go" or "Goal weight reached", then every goal under Next 4 weeks and 6 to 12 months with its tick. A tick (`toggleGoalIn`) saves and keeps the page open. No goal weight leaves the weight part out; no weigh-in asks for one.
- Wording is DRAFT in `GOALS_WORDING` and `TODAY_CARD.more`.
- Test: the card opens the page; start, now, goal, pounds to go and the bar width; goals by term; a tick saves and shows.

## 2.53.7: Same as yesterday on Today's meal cards

Chris, 2026-12-15, asked where the "same thing as yesterday" button went (it was only ever on the Food tab), then: "Yes, add it".

- **Today's meal card**: "Log what you ate" and a new "Same as yesterday" sit in one `.logrow`. The second shows only when the day before had food logged for that meal, as on the Food tab, and reads "Same as the day before" on a past day.
- **`copyFoodsOn(mealId, date)`** sets the food day to the card's day, then runs the Food tab's `copyFoodsFrom`, so a tap logs the same food under the same meal and ticks it. Today stays open.
- Test: hidden with nothing the day before; shown beside Log what you ate; a tap copies the food and ticks the meal.

## 2.53.6: Yellow rings on Search, Scan and Photo, a yellow Back on Which meal, and More from the label presses

Chris, 2026-12-15: "The back button should be yellow in the search button on the food tab." Then: "The search scan and photo buttons should have yellow borders or something to make them more clear." Then, asked whether every Food tab button animates and buzzes like the rest of the app: "Fix it and ship it".

- **Search, Scan, Photo** (`.foodquick button`): a 1.5px `--acc-line` ring.
- **Which meal?** (`openFoodMealPick`): Back is the yellow primary button, `sheetExit(W.back)`, over the quiet Back of UI review F5.
- **More from the label** (the `summary` on Enter it yourself): `summary` joins `PRESSABLE` and the press, spring and reduced-motion rules, so it shrinks, springs back and buzzes like every button. A browser check of 138 tappable things on the Food tab and the 9 pages it opens found this the only one that did not.
- Tests: the ring, the yellow Back, summary in the pressable list.

## 2.53.5: Search shows only its results, and a bigger Scan a barcode

Chris, 2026-12-15: "The word "found" is hard to see. Let's change it to "search results" and make it bigger in yellow." Then: "When you search for food the tabs should be hidden. Only show the new Search Results. Keep the search button and still have the results show up in real time." Then: "The scan a barcode button should be bigger and outlined in yellow."

- **Search results** (`FOOD_WORDING.found`): the head over search results, 22px display type in `--acc-ink` (`.foodpick h3.found`). The logged list keeps its small grey head.
- **Search mode** (`showFoodSearchMode`): any text in the box hides the tabs and the tab's list (`#food-tabs`, `#food-tabbody`; `#food-recent` on the recipe sheet). Results still come as you type; the Search button stays. An x in the box (`clearFoodSearch`, "Clear the search") empties it and brings the tabs back. `queueFoodSearch` keeps the words at once, so a redraw while the search waits stays in search mode.
- **Scan a barcode** (`.scanbar`): 56px tall, 19px words, a 23px icon, ringed in `--acc-line`.
- Tests: the head, search mode and the x, the scan button.

## 2.53.4: A yellow ring on "Enter it yourself"

Chris, 2026-12-14: "The enter it yourself button should have a yellow border."

- **`.btn.sec.own`**: a 1.5px ring in `--acc-line`, like the other food pills, on every "Enter it yourself" button: the food sheet's foot, the recipe ingredient sheet and the barcode sheet.
- The food search itself got steadier in the coach worker the same day (one retry, half an answer kept). See brofessor-coach's changelog.
- Test: every enter-it-yourself button has the ring.

## 2.53.3: A power-up when a section is finished

Chris, 2026-12-14: "It should play a sound when the section collapses when it's completed. Like the sound when Mario gets bigger in Mario Brothers."

- **Our own power-up** (`levelUpInto`, `Sound.levelUp`): a quick run up a major chord over two octaves, square over triangle, the top note held with a shimmer. Not the game's sound, which is Nintendo's.
- **When:** the tick that finishes a section, as it folds (`foldHeldSection`), on Today and the Workout tab; at once with reduced motion. `cheer('section')` gives a medium buzz with it. Quiet when Sounds is off or the phone is on silent, and skipped within 2.5 s of a perfect day's growl.
- Test: no power-up for a tick that leaves sets to do; the power-up for the one that finishes the section.

## 2.53.2: A buzz on every press, and the finished workout folds

Chris, 2026-12-14: "There are no haptics on the water buttons. There should be haptics and animation on anything press able."

- **Every press buzzes:** the buzz came only from ticks and big moments (`cheer`). Now every press of anything tappable (`pressSpring`) gives a light buzz first: water, tabs, sheets, cards, everything.
- **Never twice:** a tick made by a press skips its own light buzz, so it is still one. A bonus or a badge from the same press still buzzes after it. A disabled button gives nothing.
- Test: water, tick, big moment, tick without a press, disabled.
- **The finished workout folds on the Workout tab** (Chris, 2026-12-14: "The workout should collapse when complete on the workout tab."): today's session is now drawn as the same section Today uses (`sectionHtml`, split out of `itemList`): its name on the header, "N of M" while sets are left, then held open a moment and shut with "Section complete". A tap opens it. Opening or shutting it on one tab does the same on the other.
- Test: the workout shuts once every set is ticked, and a tap opens it.

## 2.53.1: One press for everything tappable

Chris, 2026-12-14: "Is every button that's clickable animated with the same level of animation? They should all be uniform ... Clicking on the macros in the today tab brings up the food tab so they should be animated."

- **Everything tappable presses:** the press and spring reached only `<button>`. Cards that act as buttons (the macros card on Today, the score ring and figures, Food meal rows, the week grid's cells) now press and spring too. The meal row and grid cell say `role="button"`; the meal row takes Enter and Space.
- **The same distance:** the give is set per press from the element's size (`pressSize`): 3% for a full-width card, up to 8% for a small icon, so they move about the same.
- Tests: no div or span gets a tap without `role="button"`; the give by size.
## 2.53.0: Badges and the recap

Chris, 2026-12-14: part 3 of the gamification ideas, "Badges and recap". The weekly challenge waits on his call about its points and who sets it.

- **Badges:** nine things to chase, worth no points, so ranks and the dashboard's totals do not move: first perfect day, on time all day, first new best, 10, 50 and 100 workouts, 30 weigh-ins, food logged 7 days in a row, perfect week. Worked out from the log and kept once earned (`state.badges`). A phone that first sees badges takes what its history already earned quietly; a badge earned after that gets a banner, the growl and confetti.
- **The shelf:** on the score page and at the top of Profile: earned badges lit with their date, the rest grey. The older setup badges stay on Profile beneath it.
- **The recap:** on every send, not only a complete day: points today, the streak (with today once it is complete), items done, the points split into items, on-time bonus and perfect-day bonus, any badge earned today, a warm line, and what tomorrow holds. On the Sent sheet, the Ready to send sheet and under the Complete Day screen.
- Wording is a draft for Chris.
- Tests: the quiet first look and a new badge celebrated once and kept, food and workouts counting, the shelf, the recap adding up to the day.
## 2.52.0: Points you can see, big moments, buzz and the ape growl

Chris, 2026-12-13: "We need to gamify the app as much as possible... tally the regular points and do an extra bonus animation for anything ticked that earns bonus points so they know", then "Build 1 and 2 and 4. I've been wanting to do an ape growl." He picked the chest beats growl.

- **Points as they're earned:** a tick floats "+10" from its row; an on-time tick then bursts a yellow "+10 ON TIME"; the last key item shows "+30 PERFECT DAY" in the middle with confetti. The floats add up to exactly what the day gained. No scoring change.
- **Big moments:** a new best on a lift ("New best", the lift and its numbers) when it beats every earlier day; streak call-outs at 3, 7, 14, 30 and 100 days (7 and 30 keep their old ids, so nobody sees them twice); "In reach today" under the rank bar when today's remaining points can reach the next rank; a perfect week screen once a 7-for-7 week is done. Big banners take turns.
- **Sound:** made on the phone, no files: a pop on a tick, a chime on a bonus, and five chest beats then a growl for the big moments, at most one growl every 3 seconds. A Sounds switch in Profile, on to start. A phone on silent stays silent.
- **Buzz:** the iPhone app gets the Capacitor Haptics plugin: light on a tick, medium on a bonus, success on a big moment. Needs a Codemagic build; the web does nothing.
- Wording is a draft for Chris.
- Tests: the floats add up to the day, the new best (lighter, matching, heavier), the streak marks, rank in reach, the Sounds switch.
## 2.51.2: The top of Today, a score page, and how points work

Chris, 2026-12-13, from a screenshot of Today: the week and the dots repeat, the points total says nothing, the ring's word runs into it, and the goal is a small line.

- **Top of Today:** no header dots on Today (the day strip shows the week; other tabs keep them); the ring shows only the percentage; the card shows today's points, not the all-time total; the goal is the card's last line, not a card of its own.
- **Score page:** the ring, the numbers and the rank line open it. Today (out of the most the day can give), this week and all time; the rank, its bar and the points to the next; ticked today, full days this week, streak, best streak, best day, daily average, last week; what an item is worth; the rules a tap away.
- **Rules page:** the 30 minutes of grace, the most a day can give, and two new rules: Getting started and Goal steps, with each client's own amounts.
- Wording is a draft for Chris.
- Tests: no dots on Today, the score page, the points explained.
## 2.51.1: Every button springs, and the food pages' buttons

- **Press:** every button shrinks under a finger and springs back when let go (Chris: "Every button should be animated when you press it"). A press that redraws the screen, like the water buttons, springs the redrawn button. A button with its own animation keeps it; reduced motion turns it off.
- **Add food footer:** Enter it yourself and Back no longer touch; Back is yellow (Chris). Every grey Back in the food pages is now yellow, replacing the older quiet-Back rule; Which meal keeps its quiet Back.
- **Save above Back:** Save (or Add) is outlined in yellow and Back below it is solid yellow on Enter a food, adding a food, saving a meal and saving a recipe (Chris).
- Tests: the press, the yellow Back, the outlined Save.
## 2.51.0: Week folds into Today, and a Workout tab

Chris, 2026-12-13: "I would like to have an exercise tab", then option 2 from the mockups (fold Week into Today, Workout in its place, four tabs), the workout kept on both, and the tab to hold today's session, this week, coming up and the lift history, "any exercise they do not just lifting although it will be lifting focused".

- **Today:** the day strip (week bar and day buttons) under the header; arrows or a sideways swipe on the strip turn the week, a swipe on the list does not. Another day picked shows its list, its date and Back to today; the points card, goal, meals bar and Send my day are today's only. A This week section at the bottom, shut until tapped, holds the week's card and weekly meals with the grocery list (and the item grid on a wide screen). The flame opens it; the header dots open their day on Today. The Today tab always opens on today; an old way into Week lands on Today.
- **Workout tab:** today's training (the same rows as Today, ticked either place) with the session's name, or a rest day and what's next; a tile a day for this week in Today's colours; the next 3 training days with their targets; and each exercise's saved numbers, its best and its last 3.
- **Core:** `isTraining` (every exercise, the core work, and cardio known by name, since Zone 2 is a habit; not steps or water), `liftHistory`, `liftBest`, `trainingAhead`.
- Wording is a draft for Chris.
- Tests: core helpers, the Workout tab, the day strip; the Week tab tests moved to Today. Swipe checked with real touch events in headless Edge.
## 2.50.3: A section finished late folds shut

Chris, 2026-12-13: "The section should collapse after I check the options. It stays open unless you check 'I did it on time'." Then: "It closes but the completed on time button stayed. That should go away."

- A section's last tick holds it open for a moment, then folds it. The fold looked only at the element after the header; with two or more late ticks that was the section's own "Completed on time" button, so the header turned shut and the list stayed open. The fold now steps past that button, and redraws the screen if anything else is in the way.
- The section's "Completed on time" button shows only while the section is open, and goes with the fold. Open the section to use it.
- Test: no section button on a shut section, one on an open one. The fold itself was checked with real taps in headless Edge, before and after.

## 2.50.2: A clearer questionnaire, with arrows and swipe

Chris, 2026-12-13, from the first real test of Say it instead and a look at the form on his phone.

- Say it instead names what it filled ("Filled from what you said: wake up, bed time.") instead of a count, and each filled question carries a "Filled in" or "A guess" tag on that step. With a form already answered, a count alone left the client guessing which answers changed.
- The questionnaire's look: each question is bigger (19px bold) and in the app's red, with a blue number; picked answers stay yellow. Under the red or blue accent the colours rotate, as the tab bar's do, so no two jobs share one. Questions are spaced with a line between them. The step bar has one segment per step, the current one glowing.
- Arrows either side of the step count move a step, and a sideways swipe does too (left for next, right for back). No arrow or swipe goes past the last step, whose way on stays its own button. Back stays at the bottom.
- Tests: the note's names and tags, the step bar, the arrows; two tests now read "Step 1 of" from the visible text. The swipe was checked with real touch events in headless Edge.
## 2.50.1: The welcome no longer loops on a new intake link

Found by Chris, 2026-12-12, testing Say it instead: "Send the form again" opened in a browser that already held the same client's plan. I'm in recorded the consents, the plan took the answers and cleared the held copy, and the welcome came straight back, so the form could never be reached.

- `intakeNeedsWelcome` skips the welcome when the plan on this phone is the same client's and has the current welcome answered; the consents are on file under that client's id.
- Test: the welcome is not asked on such a link, and when it is asked (an out-of-date plan), I'm in goes through to step 1.

## 2.50.0: Say it instead, the intake answered by talking

Chris, 2026-12-12: "Is there a way for a client to answer the questions verbally?", then the plan approved.

- Each intake step that can be talked through has "Rather talk? Say it instead" under its title. The client talks into a box using the keyboard's microphone; "Fill it in" sends the words to the coach server, which fills that step's blank answers. A note says how many were filled, which were a guess and what they didn't say.
- Only blank answers are filled; a tap always stands. The prescription page, the pre-exercise question, pregnancy and "on anything prescribed?" are taps only.
- The words are saved as they are typed, and kept with the answers (`BeastCore.SAID_KEYS`): the coach reads them under the step as "In their own words".
- New in the core: `sayQuestions`, `sayClean` (checks every answer against its question), `sayMerge` (blanks only), `SAY_PROMPTS`.
- The mockup's grey Back is "Not now": no page closes on a grey Back (Chris, 2026-12-10).
- Approved wording from the mockups; the step prompts other than the work day's, the note's lists and the error lines are drafts.
- `RX_DOSE_BOUNDS` is marked approved (Chris: "Ranges are fine").


## 2.49.9: a client never loses intake answers

Chris, 2026-12-12: "It's really important the client doesn't lose any info they've entered. It takes a long time and they may have to do it in two sittings."

- Start over on the texted-code screen asks before it erases the answers.
- A new link for the same client opens where they stopped, with the unsent answers from this phone. Answers never go into somebody else's link.
- The phone's copy and the server's copy of a form are joined answer by answer (`BeastCore.mergeDraftAnswers`). Before, the fuller copy replaced the other.
- Not now keeps a form the client changed (an update, a re-sent link, the routine asked again) and says where to finish it. Profile shows "Finish my answers". Update my answers picks up a form under way. A form only looked at still closes.
- Putting the app away sends answers still waiting to be saved, at once.
- New words are a draft, awaiting Chris (`INTAKE_KEEP`).

## 2.49.8: the prescription step recommends nothing; a dose that looks way off is flagged for the coach

Chris, 2026-12-12: "Yes drop them. We need to flag if someone enters a dose that seems way off."

- The line about taking it in the morning is gone from under each medicine's time of day. The step says "We will never recommend changes to meds", and it now holds to that.
- The dose boxes are empty. They showed "100" and "200" as grey examples.
- New `BeastCore.rxDoseFlags(answers)`: names an amount outside a wide range for testosterone, GLP-1, thyroid and metformin, a unit the medicine does not come in, and zero for any medicine. The coach's dashboard shows it. The client is never told, and nothing is suggested. The ranges are a draft, awaiting Chris.

## 2.49.7: the intake's send screen, a quiet Back on "Which meal?", and servings in food search

Chris, 2026-12-12: "continue the UI review", then "Yes, build them". The no-wording fixes from part 3 of the UI review.

- On the intake's send screen, "Send it to your coach" stays at the bottom of the screen while the answers scroll.
- Answers show times and dates in words: "6:30am" and "Jun 15, 1985".
- "Change" on each section is a full-size tap target.
- On "Which meal?", Back is the quiet button.
- A food search result reads in the food's own serving when it has one, such as "Per 4 oz: 123 calories". Without one it reads "Per 100 g".

## 2.49.6: the light theme keeps the electric colours, a quiet Back, and a title on Profile

Chris, 2026-12-12: "I would like to have the same feel for both dark and light. Use the electric shades of each color in dark in the light version. It's important the app feels modern and energetic." Also the no-wording fixes from part 2 of the UI review.

- In the light theme the done colour and the selected tab are the bright orange, as in dark.
- Bars and rings fill in the accent on a near-black track in light, so the bright fill keeps its punch.
- Thin outlines and small icons (the back arrow, the "+" buttons, the pill buttons, the Search, Scan and Photo icons) use the line colour, so they show on white. Dark is unchanged.
- Back is the quiet button on a sheet that has its own action: add a food, a recipe's ingredient search, scan.
- The gear's page has a title, "Profile", and a back arrow that returns to the tab it was opened from.

## 2.49.5: the Food tab's day arrows name their day

Chris, 2026-12-12: "continue the UI review". The low items A9 and A7 of the 2026-12-11 review.

- The Food tab's day arrows name the day they go to, such as "‹ Fri" and "Today ›". They read "Before" and "After". The forward arrow is hidden on today.
- The toast has a shadow, so it reads as floating over the page.

## 2.49.4: Today's meal squares, a shorter score card, real buttons, and the Brofessor's portrait

Chris, 2026-12-12: "The food total on the today tab should be the squares of calories and macros like on the food tab. Every aspect of the app should look modern and sleek." Then "continue the UI review" and "Brofessor tab".

- Today's meals card shows the Food tab's four squares: calories, protein, carbs and fat. One builder makes them for both tabs. Carbs and fat always show on Today now.
- The score card is shorter: a smaller ring beside the points, the week and the rank bar, so the checklist starts higher (UI review A1).
- Row actions ("Log what you ate", "See swaps", "Completed on time", "Set your shake", the weight change) are outlined buttons, as on the Food tab. They were green text (A4).
- A square with no target reads "0 g" as one value (A6).
- The Brofessor tab with coaching off shows his portrait, large, with the pitch as his speech bubble. The words are unchanged (A2).

## 2.49.3: the day's totals show with planned meals off, and a planned meal shows what it is

Chris, 2026-12-12, with two screenshots of the Food tab: "When the meals are turned off the total calories and macros should be shown. When they are turned on the actual meal should be shown." Asked about Today: "Yes, Today too".

- Planned meals off: the Food tab's four boxes and Today's meals card keep the day's totals ("0 of 2,915 calories"). They showed only what was eaten. The totals are the planned meals added up. Today's meal count still reads "1 eaten".
- Planned meals on: an open meal's row on the Food tab shows the meal and its own calories and macros. It read "0 cal, 0 g protein" until ticked. A ticked or logged meal shows what was eaten, as before.
- This reverses part of the 2026-12-09 rule that the switch hides every goal from the plan. The Brofessor tab's card and what is sent to the coach still hide them.

## 2.49.2: one tap says a whole section was done on time

Chris, 2026-12-12, with a screenshot of five late exercises: "One click to say the workout was done on time. Currently you have to click each exercise individually."

- A section with two or more ticks that read "Late" gets one button under its heading, shown with the section open or shut. One tap marks every late tick in it on time. A tick that was already on time keeps its clock time.
- The same limits as the row's own button, through one shared rule: only ticks made on the day itself, never on a locked past day.
- Both buttons read "Completed on time" (Chris's wording). The row's button read "I did it on time".

## 2.49.1: the flame and the dots show the day, the same way on every tab

Chris, 2026-12-11 and 12: "Green until the day is complete then red." "Once a dot turns red because the day is complete it stays red... If a day is finished and it's not complete it turns blue and stays blue."

- **The flame** is the main colour until today is complete, then the complete colour, at any streak. A streak of 0 used to grey it; now it only holds still.
- **The dots under the name** each keep their own day's colour. A complete day is the complete colour and stays it, a day that ended short is the missed colour and stays it. Today's dot is filled with the main colour and turns with the flame. Complete-day dots used to follow today, all together.
- **A past dot is judged as the Week tab judges that day**: complete only when every item was done on the day. It was the streak's rule, key items only, so a dot and its Week button could disagree. The streak itself is unchanged.

## 2.49.0: the app asks before another client's plan replaces the one on a phone

A plan link opened on a phone that already held a plan was applied with no question, whoever it was for (Chris, 2026-12-11).

- **A link for a different client now asks first.** The screen says the plan on the phone would be replaced and its progress and history erased. "Keep my plan" changes nothing. "Replace my plan" starts the other plan clean. Nothing is kept until the client chooses, not even the link.
- **An update link for a different client no longer merges into the plan on the phone.** It used to add the other client's items to this client's history and keep this client's keys. It asks the same question.
- A client's own links go through as before. So does a link with no client id, built before 2026-09-23, because it cannot be told apart.
- **Week tab:** the "Weekly Meals" heading sits level with "Generate weekly grocery list". It was 9px low.

Rule change: no. The core changes only its version number. The warning's wording is a draft.

## 2.48.0: the shake is due when the client agrees to finish it

- **A new intake question:** "When will you finish your extra protein each day?" The choices are at breakfast, by lunch, after work and before bed. The coach turns the answer into the shake's due time.
- **A shake due later in the day is its own row.** Outside the Breakfast group it does not tick breakfast, and it has its own "Log what you ate", which logs under no meal. In the Breakfast group it is one row with the meal, as in 2.47.0.
- **An open shake says how far along it is:** "24 g of 40 g of protein from shakes and powder so far." Scoops taken at separate times of the day add up, as they did in 2.47.0.

Rule change: no. One intake field is added to the core, `proteinWhen`.

## 2.47.0: the shake is breakfast, a ticked plan counts with extra food, and several foods log at once

Every plan has a "Protein shake" habit and a "Breakfast" meal in the Breakfast group. They were two ticks with no link, so a shake logged under breakfast ticked the meal and left the shake open.

- **Breakfast is one row on Today and on the Week tab: the shake.** Ticking it ticks the breakfast meal. Each item still scores its own points, and no plan changes.
- **Ticking the shake logs it.** A client's own shake recipe is logged under breakfast, one serving, and only it counts. With no recipe, the planned breakfast is the shake.
- **"Your shake".** A client picks one of their recipes as their shake, or builds one. A recipe with "shake" in its name is picked up with no setup.
- **Enough protein ticks the shake, at any time of day.** A shake or protein powder logged under any meal ticks it once those foods add up to 40 g of protein. Two scoops of whey pass, one does not. Other food never ticks it: eggs alone are logged and counted, and the shake stays open.
- **The tick decides what a meal counts.** A planned meal ticked by hand counts the plan, and food logged after that counts on top. Food logged with no tick stands in place of the plan. This replaces the 2.40.0 rule that any other food hid the plan. It applies to every meal, and to what the coach and the dashboard add up.
- **Several foods at once.** On the "What did you eat?" sheet a tap on a plus picks the food and the sheet stays open. The yellow button reads "Add 3 to Breakfast" and logs every pick together, so the meal is ticked once. It used to log one food, tick the meal and close.

Rule change: yes. `mealPlanState`, `mealEatenTotals` and `mealTotals` count a ticked plan plus the foods logged beside it. New in the core: `isShake`, `mealPartner`, `isShakeFood`, `shakeProtein`, `SHAKE_MIN_PROTEIN`.

## 2.46.0: easier to read and easier to get around

Many clients are older. Small type was hard to read and the way out of a page was easy to miss.

- **The way out of a page is one yellow button, pinned to the bottom of the screen.** It was grey on Ranks and points and on other pages, and sat below a long scroll. The word says what it does: Close for a page that was only read, Done after a change, Back when it returns to the page before. A Cancel or "Not yet" beside a main action stays grey, so the action keeps the colour.
- **Past chats closes from the bottom.** Close is the yellow button; "Start a new chat" sits above it in grey. A past chat has Back at the bottom, not small text at the top.
- **The chat opened from a goal card** has "Back to your goals" where the tab bar would be, in yellow.
- **Bigger type.** Every size of 17px and under is 2px larger, and 18px and 19px are 1px larger. Nothing a client reads is under 13px; the smallest was 10px.
- **Bigger buttons.** Every small control is at least 44 points across or tall, Apple's minimum for a finger.
- **A small arrow marks a line that opens a page:** the rank bar on Today and "How scoring works" under the checklist.
- The food page's tab row sizes each tab to its word, and the header's date line stays on one row.
- No change to scoring, to what is sent to the server, or to anything the dashboard reads.

## 2.45.3: full-screen pages clear the status bar, and the rank row is a row again

- **A full-screen page keeps clear of the status bar.** Past chats, a past chat and the food pages sat under the clock, which hid the title and the close button. The page's own top padding now leaves the room.
- **Past chats has no drag handle.** The page cannot be dragged down. A long chat title holds to two lines and ends in "…".
- **Ranks and points draws the rank you hold as a full row.** The typing cursor in a live reply shared a style name with that row, and its rule made the row 2 pixels wide and blinking. The cursor has its own name.
- No change to scoring, to what is sent to the server, or to anything the dashboard reads. The version moves so installed apps fetch the new page.

## 2.45.2: the Brofessor tab holds its place

- **The tab opens at the last reply,** just under the header, and at the top when there is no reply yet. It opened at the first message. The chat opened from a goal card does the same.
- **The header stays below the status bar.** It slid up under the clock when the chat scrolled, which hid the name and the message count. The count ("2 / 20 today") and Past chats now sit on the name's row, so the line under the name has the full width.
- **A half-typed question is kept** on the phone until it is sent, through a change of tab and through the app closing. It goes when the chats are deleted. The box's height follows the phone's width; a second line was cut in half.
- **When a reply lands the screen goes to its first line,** not its end. A question that did not send goes to the end, where Retry is. A client who touched the screen while the reply came in is left where they are.
- **A long chat draws its newest 40 messages.** "Show earlier messages" brings back 40 more and holds the screen still. The phone keeps the newest 400, as before.
- No change to scoring, to what is sent to the server, or to anything the dashboard reads. The version moves so installed apps fetch the new page.

## 2.45.1: the Food tab and Today show a meal the same way

- **Planned meals off, Food tab:** a meal that is ticked and has food logged shows as done or late, with the filled tick and "Meal Logged. Press to edit.", as Today shows it. It showed as open. A tick with only the plan behind it stays hidden, as the plan is.
- **Planned meals off, Today:** the meal card shows the meal's name, the totals of the food logged or "Nothing logged yet", and the food logged. The planned dish, its numbers, its notes and its swaps are hidden.
- **Today lists each logged food on its own row** with its amount and numbers, as the Food tab does, in both switch positions. It was one line of names.
- **The collapsed line on a Food tab meal is 15px** (was 12px). A long line wraps to a second row, between two numbers.
- No change to scoring or to anything the dashboard reads. The version moves so installed apps fetch the new page.

## 2.45.0: a day that is over is judged by the plan it had

- **Moving a training day no longer rewrites the past.** A plan update that moved an exercise to another day made every earlier day owe it on the new day. Finished days turned to missed and the streak ended (Chris, 2026-12-09). An item kept across an update now carries the schedule it had (`was`: days, frequency, streak flag, optional flag, each until a date), written on the phone by `keepSchedule` and read by `scheduleOn`. Days before the update keep what they owed. The day of the update and later follow the new plan.
- The same holds for an item that becomes a streak item or stops being optional.
- **A removed item keeps earning for the days it was on the plan.** A plan update that dropped an item took its past points with it, and dropping the oldest item moved the start of the plan. The phone now keeps a dropped item as ended (`state.past`, `endedAt`, written by `retire`). It is gone from today and every day after, and is never in the perfect week. Anything in the app that scores or shows a day by its date reads the plan plus the ended items (`scored()`); everything else reads the plan as it is now.
- A plan link never carries either record. Days already re-judged before this version are not restored. A first-time setup link still starts the phone clean.

## 2.44.0: a draft's plan block says why it cannot be read

- `validateDraft` used to answer "That is not valid JSON" for every unreadable draft. It now says which: no plan block, a block that is cut off, or a mistake with the words around it. The result carries `fault` and `cut`. `draftFault` is exported. No change to the client app's screens.

## 2.43.0: type an amount, remove saved foods, exact cards

- **An exact amount can be typed.** Tap the number on the amount sheet. 5 g, 137 g and half an ounce can be logged. The − and + buttons stay and keep their own steps. What is not an amount is marked and not saved (`parsePortionQty`, `stepPortionQty`).
- **Changing a logged food opens on its own amount** (`entryPortionPick`). It opened on the amount last used for that food anywhere.
- **Saved meals, recipes and your own foods can be removed**, with a × on each row. Food already logged stays. The three unreachable list functions are gone.
- **My Foods is gathered once.** It was rebuilt from the food log every time the app opened, which filled it with recipes and coach estimates, and would have brought a removed food back. Recipes are no longer gathered into it.
- **Undo on a water card takes back only what the card added.** It restored the whole water record from before the card.
- **A card belongs to the day it was offered.** On a later day it cannot be applied.
- **Changing the dish on a swap card drops the old numbers.** The card is no longer applied with them. A button asks the coach for the numbers.
- **A logged meal on the Food tab takes the colour Today gives it.** The done colour when it was ticked on time, the late colour when it was ticked late: the name, the tick and the edge. It was grey with a red tick. A rule test holds the two tabs together. The row says "Meal Logged. Press to edit." (the owner's wording), and a press on a logged meal now opens it. It used to untick it; the tick itself still unticks.
- DRAFT wording, for the owner: the three card lines and the My Foods remove question.

## 2.42.0: one rule for a meal

Rule change, approved by the owner on 2026-12-09: logging food under a meal ticks the meal.

- **Logging food under a meal ticks it.** One tick now means "dealt with" everywhere: the streak, points, reminders, the Week tab and what the coach is told. Food of your own counts only itself. Ticking the planned meal counts the plan's exact calories and macros. A tap still unticks by hand.
- **Taking the food away opens the meal again.** Removing the planned line, or the last food logged under a meal, unticks it. Before, the line vanished and the calories stayed.
- **Unticking a meal on Today removes its planned numbers.** Before, the planned line stayed in the food log.
- **A planned meal counts once.** "Same as yesterday" no longer copies the planned line, which could double a meal. When yesterday was the planned meal, it ticks today's.
- **The core owns the planned line.** Its key is written once, in `beast-core.js` (`planFoodKey`, `isPlanFood`, `dropPlanFood`, `realMealFoods`). It was written inline in nine places.
- A Food tab tick made after midnight for the day before is stamped to its own day, as a tick on Today is.
- Protein, carbs and fat show their unit when there is no goal.
- **The Planned meals switch is said out loud.** With it off, the coach is told so, and the day report carries `plansOff`, so the dashboard shows "Plans off" and not "0/4". This is one new fact that leaves the phone.
- **Chat.** At a daily or monthly limit, a pause or a dead link, the chat shows the line the server sent, not "Didn't send". An app closed in the middle of a reply opens with the half reply gone and Retry on the question. A coach that never answers gives the question back after 2 minutes. Retry on a photo question whose photo is gone sends nothing and says so (DRAFT wording).

## Rules that need the owner's word

The shared core is still 2.41.0. Nothing in the app changed.

- `AGENTS.md` lists the rules that change only on the owner's word: what leaves the phone, the keys, the contract versions, how a day is counted.
- `rules.test.js` pins four of them. `rules.hosts.txt` lists the hosts the app names.
- Every pull request now runs the tests and `tools/rule-check.mjs`. It fails when a protected file changes, or a test named `rule:` is removed or renamed, unless the description has a line that starts with "Rule change:".

## A private key for each phone

The shared core is still 2.41.0.

- The first time the app opens with a plan, it swaps the two keys that came in the plan link for private keys held only on this phone. It does this before it sends anything else.
- A plan update that still carries the link's keys changes nothing. A newly issued key is taken and swapped in its turn.
- The phone keeps a device key beside the plan, so the same phone always gets the same private keys back. A transfer code sends that device key, so the phone that redeems the code can take the link over.
- With an older server, no signal, or a link another phone already holds, the app carries on with the keys it has.

## Error notes on Windows

The shared core is still 2.41.0.

- When the app counts an error, the note keeps the file and line on a Windows computer too. A path like `C:\Users\...\app.test.js` and a `file:///` address are read the same way as a web address or a Linux path. The note still says only the file name and the line, such as `app.test.js:2181`. The folder is not included.
- Quoted words and long token-like text are still left out.

## 2.41.0

The Food tab can hide planned meals.

- A Planned meals switch sits under Search, Scan and Photo. It starts on, and the choice stays on this phone.
- On shows the plan the way it does now. Off hides every planned meal and leaves its numbers out of the day, including ones already checked. Turning it back on brings them back. A meal with nothing logged says Nothing logged yet, with + Log food.
- Tapping the meal row or its check marks the planned meal eaten, and adds that meal’s calories, protein, carbs and fat. Tapping again takes those numbers back off.
- With the switch off, the small goal under each day number is hidden. That goal is only the planned meals added up, and the phone has no separate daily target. The Brofessor’s Today card, the Today meals bar, food history, the numbers sent with a question and with the day, and meal reminders count only food you logged. A checked plan does not count.

## 2.40.0

The Food tab is easier to read on a phone.

- Search opens empty every time. The box says Search foods. What you searched last time is cleared, and History is still there.
- A meal row is two lines. The name sits with the check and the chevron. Under it, smaller grey text says only what was eaten, in full words: the time, calories, protein, carbs, and fat. Nothing logged reads as zeros. The line stops before the chevron instead of running under it.
- Logging your own foods no longer checks the meal, and it no longer counts the planned meal. The planned description stays only while nothing else is logged for that meal. The plan itself is still stored.
- After you tap a searched food, you pick a serving size. USDA portions come first when the server sends them, then grams and ounces. An older server, or a barcode, still offers grams and ounces, and a label serving when the food has one. A half button sets one half. The line under the stepper shows the grams and the calories. Add saves it the same way as before, with a label such as “1 medium”.

## 2.39.0

The Brofessor types his reply as it comes in, and a reply can offer a meal swap or a glass of water.

- His answer fills in while he writes it. The “Thinking” line stays only until the first words arrive. If something is flagged as a crisis, those words are dropped and only the notice is shown. If the reply fails after it has started, the question can be retried, the same as before.
- A swap card and a water card each have Apply. Apply changes that meal for today, or adds the water, using the same meal and water records the rest of the app already keeps. Undo puts back exactly what was there. A card the phone cannot use stays on the screen, switched off, with a short reason.
- Past chats is the clock in the header. It lists earlier conversations and opens one to read. Cards in an old chat have no Apply. If the server does not have past chats yet, the clock stays hidden.
- A server that still answers in one piece keeps working. The live reply, the cards, and past chats show up once that server is deployed.

## 2.38.0

The Brofessor tab leads with today.

- When the chat is empty, or it is a new day, a card at the top shows the day and the streak, protein eaten against the meal plan, the next meal that is not ticked, and the next weigh-in when the plan has one. Three quick replies sit under the card and send themselves when tapped. The old three fixed questions are gone. The card folds away after the first message of the day.
- A reply that names foods can be edited before it is logged. Each row has a minus and a plus. Counts step by one, and a half steps by a half. The calories and the other numbers move with the amount. Log it saves what you changed. The card says the numbers are an estimate.
- A message that does not send stays in the chat with a red outline and Didn't send · Retry. Retry sends the same message again. It is left out of later questions until it goes through.
- The header shows how many messages were used today, once the server has said, and turns red when two are left.
- Opening the tab no longer shows Thinking while it checks in. Thinking shows only while a reply is on its way.
- The share question and the photo line now say what actually leaves the phone. The share question is a new welcome version, so it is asked again. The photo line is not.
- The message box grows to about five lines. On the Food tab, Photo opens the chat camera only when coaching is on and I'm in has been tapped. Otherwise it says so and stays on Food.

## 2.37.0

The Food tab uses slim meal rows.

- Each planned meal is one short row: a tick, the name, the time, and how many calories and grams of protein are logged against what was planned. The row starts closed, so a full day fits on the phone.
- An open tick is the accent colour. A ticked meal turns red and stays where it is.
- Ticking a meal that has nothing else logged records the planned meal itself. Ticking again removes that record. If other foods are already logged there, the tick only marks the meal done, so the numbers are not counted twice.
- Tap the row to open it. It shows what the meal is, Log what you ate, and Same as yesterday when yesterday had foods for that meal.
- Log what you ate opens on the meal you tapped. It has four tabs: History, My Meals, My Recipes, and My Foods. History is foods you have logged. My Meals can copy yesterday and lists meals you saved. My Recipes is where you make a recipe. My Foods keeps foods you type in, including ones already in an older log, and does not write over that log.
- Search, Scan and Photo keep a small icon. The day's totals still update when a meal is ticked or unticked.

## 2.36.0

The Food tab is easier to use.

- Search asks which meal the food belongs to. Snack is one of the choices.
- Foods you have logged, and meals you have saved, show on the Food tab when you have any. Tap one, pick the meal, and it is logged again.
- Search starts after a short pause once you have typed at least two letters. Fewer than two letters asks you to keep typing, and does not call the server.
- A food that comes with a serving starts at one serving. A food without one still starts at 100 grams.
- A USDA food is credited to USDA FoodData Central. An Open Food Facts food is credited to Open Food Facts (ODbL). A food you type in has no credit line.
- The bottom of a tab can scroll clear of the tab bar, including on a phone with a home indicator.

A food from search still has the same shape as before.
