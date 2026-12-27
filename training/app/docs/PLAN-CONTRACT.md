# The plan file: the contract between the coach and the app

`plan/plan.json` is the owner's whole program. The coach (the training-coach skill) writes it, `scripts/plan-check.mjs` must pass on it, and the app shows it. Nothing about a workout lives in the code. `plan/library.json` holds ready workouts in the same day shape.

## plan.json

```jsonc
{
  "v": 1,
  "owner": "דנה",                 // first name, shown on the home screen. "" is allowed
  "title": "חזרה לכוח",            // short name of the program
  "made_on": "2026-12-27",
  "week_target": 3,                // workouts a week, 1..6: the floor the owner said, not the wish
  "gap_rules": [{ "tag": "heavy-pull", "hours": 48 }], // [] is allowed. Two days that carry the tag never sit closer
  "goal": null,                    // or: { "exercise": "<day key>/<exercise key>", "goal_kg": 30, "by": "2027-03-31", "step_kg": 2.5, "clean_sessions": 3 }
  "days": [ Day, ... ]             // 1..12, in rotation order
}
```

### Day

```jsonc
{
  "key": "a",                      // ^[a-z0-9-]{1,40}$, unique, NEVER changes once logged on
  "name": "כל הגוף, פעמון אחד",
  "focus": "רגליים · דחיפה · גב",
  "accent": "umbra",               // umbra | tide | moss | clay | fathom | pulse
  "minutes": 30,                   // the whole workout, warm up included
  "tags": ["כל הגוף"],
  "source": "custom",              // or "library:<id>"
  "warmup": [{ "name": "", "seconds": 60, "detail": "" }],   // 1..12 steps, 180..720 seconds in total
  "exercises": [ Exercise, ... ],  // 1..10
  "blocks": [ Block, ... ]         // every exercise sits in exactly one block
}
```

### Exercise

```jsonc
{
  "key": "goblet",                 // unique inside the day, NEVER changes once logged on
  "name": "גובלט סקוואט",
  "area": "legs",                  // legs | hinge | push | pull | shoulders | arms | core | carry | mobility | full
  "dose": "3 סטים של 8",           // the sentence the owner reads
  "sets": 3,                       // 1..20, the rows the app draws
  "reps": 8,                       // or null for a hold or a distance
  "weight_kg": 16,                 // or null = body weight
  "needs": ["kettlebell"],         // equipment ids, [] = nothing
  "tags": [],                      // e.g. ["heavy-pull"], ["overhead"], ["spine-flexion"], ["ballistic"], ["jump"], ["hang"], ["deep-knee"], ["wrist-load"]
  "cue": "one short line, always on screen",
  "cues": ["what to look for"],    // 0..5
  "mistakes": ["common mistakes"], // 0..5
  "video": null,                   // or { "url": "https://www.youtube.com/watch?v=XXXXXXXXXXX", "title": "", "channel": "" }
  "progress": { "kind": "kg", "clean": 3, "step_kg": 4 }
  //  { "kind": "reps_then_kg", "clean": 3, "cap": 8, "step_kg": 4 }  a rep first, up to cap, then the weight and back to reps
  //  { "kind": "reps", "clean": 3, "cap": 15 }                       body weight: a rep, up to cap. The app only suggests it
  //  { "kind": "none" }
  //  optional, on the two kinds that move the weight: "max_kg": 16, the heaviest one the owner has.
  //  At max_kg the app never raises. It says there is no heavier one at home, and to ask Tamir for the next step
}
```

Equipment ids: kettlebell, kettlebell-pair, dumbbells, barbell, bench, pullup-bar, dip-bars, rings, bands, weight-belt, cable, machines, box, mat, floor-space.

### Block

```jsonc
{
  "title": "כוח",
  "minutes": 12,
  "format": "3 סבבים. 60 שניות בין התרגילים",
  "exercises": ["goblet", "row"],                  // keys, in order
  "clock": { "kind": "rest", "seconds": [45, 60, 90] },   // or { "kind": "emom", "minutes": 12, "stations": ["goblet", "row"] }
  "rest": { "between": 60, "after": 90 },          // seconds. required for a rest block. 0 = straight on
  "for_time": false
}
```

In an EMOM, `minutes` is a multiple of the number of stations, and every station's `sets` = minutes / stations.

## How it reaches the database

The app syncs the file into `training_days` / `training_exercises` under the owner's own session, on the first page load after a deploy. Rows are matched by `key`.

1. New key: a new row. Known key: name, dose, sets, reps, cues, video, order are updated.
2. `target_weight_kg` moves in the app when the owner earns a raise. So the sync touches it only when the file's own weight changed since the last sync (`plan_weight_kg` keeps the file's last value).
3. A key that left the file is archived (`active = false`), never deleted: its history stays.
4. A plan that fails the shape check is never synced. The app shows the last good program and one Hebrew sentence.

## library.json

`{ "v": 1, "credit": "", "tags": { id: Hebrew }, "exercises": { key: Exercise + start_kg, easier, harder }, "workouts": [ Day + id, level, who ] }`. `start_kg` is `{ light, medium, strong }` or null, and `weight_kg` in a library workout is always the light one: the coach sets the real weight. The app ignores the extra fields. `"warmups": { name: { for, steps: [step + needs, tags] } }`: the tags of a step say what it loads, `swing` means only for someone who knows swings. The builder takes out the steps that do not fit the person.
