# Push or Deload?

One honest call per lift, from your Hevy history: **push, repeat, deload, or
not enough data** — with the evidence, the counter-evidence, and a confidence
computed from how complete the data is.

Most training apps invent a readiness score. Hevy knows what you lifted; it
does not know your sleep, soreness, illness or stress, so this never pretends
to. Decisions are per lift, compared against your own previous block
(median of 3 vs median of 3), and a deload requires converging evidence:
performance down *and* effort up *and* more. One bad session is noise, and a
planned light day is excluded from the trend rather than punished. When the
history cannot support a call, it says exactly what is missing.

## Run
```bash
node server.js            # http://localhost:8791, synthetic demo included
node --test test/engine.test.js
```
No dependencies. Demo data is synthetic and labelled as such everywhere.

## Hevy OAuth (read-only)
Scopes: `read-workout`, `read-profile`. No write access, no database, no
training data stored; tokens live in an encrypted httpOnly cookie and the
client secret never reaches the browser. Refresh tokens rotate and are
persisted before use.

```bash
HEVY_CLIENT_ID=... HEVY_CLIENT_SECRET=... \
HEVY_REDIRECT_URI=https://your-domain/api/oauth/callback node server.js
```
The redirect URI must match the Hevy developer portal exactly.

## Limits, stated plainly
Estimated 1RM compares your own sessions; it is not a measured max. Loaded
sets above 12 reps and bodyweight-only work are not scored for performance.
Thresholds are transparent heuristics in `lib/engine.js`, not clinical
findings. This is training-log analysis, not medical advice.
