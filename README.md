# Beast Mode

The client app for The Brofessor. A link from the coach opens a daily checklist. The Food tab is where meals are ticked and food is logged. The plan stays on the phone.

The Brofessor tab is the chat. On an empty day it shows a card of what the phone already knows: the streak, protein against the meal plan, the next meal not ticked, and a weigh-in when the plan has one. A reply fills in as it is written. A reply can offer a meal swap or a water log; Apply changes that meal for today or adds the water, and Undo puts it back. Past chats, from the clock in the header, reopens an earlier conversation to read. A reply that names foods can be changed before it is logged. A question that does not send can be retried. Sharing progress sends the streak, points and rank each day. A chat also sends your name, goals, checklist, meals and food, weight and water. A meal photo goes to the AI for that reply and is not kept after.

Log what you ate has four tabs:

- History: foods logged before, newest first. Plus adds one again.
- My Meals: create a meal from what is logged today, copy yesterday's foods for this meal, and add a saved meal.
- My Recipes: create a recipe, and add a saved recipe.
- My Foods: foods typed in by hand. They stay saved. Older handwritten foods already in the log are added here once, and the old log lines are left as they are.

## Automatic tests

DRAFT, awaiting Chris.

Every pull request into main, and every push to main, runs the tests on two machines: one Windows and one Linux. GitHub does this on its own. A failure on one machine does not cancel the other. Nothing is deployed from that run.

The same command, from this folder:

`node --test beast-core.test.js goals-steps.test.js barcode.test.js native.test.js worker/worker.test.js app.test.js rules.test.js`

One test is left unfinished on purpose. Its name starts with "tier 4b" and it is about points for steps. It shows as todo and does not count as a failure.

The runs use Node.js 26. That is the current long-term support release. This repo does not name a Node version in package.json or in an .nvmrc file.
