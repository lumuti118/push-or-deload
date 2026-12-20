'use strict';
/*
 * Push or Deload? — a transparent decision engine over Hevy workout history.
 *
 * Design rules (the whole point of the product):
 *  1. One decision per lift, never a whole-body "readiness score".
 *     Hevy knows what you lifted. It does not know your sleep, illness,
 *     stress, soreness or HRV, so we never pretend it does.
 *  2. A deload needs converging evidence. One bad session is noise.
 *  3. When the data cannot support a call, the answer is "not enough data",
 *     with the exact thing that is missing — not a confident guess.
 *  4. Every call ships its evidence, its counter-evidence, and a
 *     confidence that is computed from data completeness, not vibes.
 */

const DAY = 86400000;
const round = (n, d = 1) => (n == null || !isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, b) => (a == null || b == null || !b ? null : ((a - b) / b) * 100);

/* Epley, but only where it is defensible: 1-12 reps, loaded sets. */
function est1rm(weight, reps) {
  if (!weight || !reps || reps < 1 || reps > 12) return null;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

function sessionsFor(workouts, now = Date.now()) {
  const byExercise = new Map();
  for (const w of workouts || []) {
    const t = Date.parse(w.start_time);
    if (!isFinite(t) || t > now + DAY) continue; // ignore future-dated logs
    for (const ex of w.exercises || []) {
      const sets = (ex.sets || []).filter(s => s.type !== 'warmup');
      if (!sets.length) continue;
      const loaded = sets.filter(s => s.weight_kg > 0 && s.reps > 0);
      const top = loaded.reduce((best, s) => {
        const e = est1rm(s.weight_kg, s.reps);
        return e && (!best || e > best.e1rm) ? { e1rm: e, weight: s.weight_kg, reps: s.reps, rpe: s.rpe ?? null } : best;
      }, null);
      const rpes = sets.map(s => s.rpe).filter(v => typeof v === 'number');
      const key = ex.exercise_template_id || ex.title;
      if (!byExercise.has(key)) byExercise.set(key, { id: key, title: ex.title || key, sessions: [] });
      byExercise.get(key).sessions.push({
        date: new Date(t).toISOString().slice(0, 10), t,
        top, sets: sets.length,
        hardSets: sets.filter(s => s.type === 'failure' || (typeof s.rpe === 'number' && s.rpe >= 8.5)).length,
        failureSets: sets.filter(s => s.type === 'failure').length,
        volume: round(loaded.reduce((a, s) => a + s.weight_kg * s.reps, 0), 0),
        reps: sets.reduce((a, s) => a + (s.reps || 0), 0),
        rpe: rpes.length ? round(mean(rpes), 2) : null,
        rpeSets: rpes.length,
      });
    }
  }
  for (const e of byExercise.values()) e.sessions.sort((a, b) => a.t - b.t);
  return [...byExercise.values()];
}

function analyseExercise(ex, now = Date.now()) {
  const s = ex.sessions.filter(x => x.top);
  const all = ex.sessions;
  const last = all[all.length - 1];
  const daysSince = last ? Math.floor((now - last.t) / DAY) : null;
  const rpeCoverage = all.length ? all.filter(x => x.rpe != null).length / all.length : 0;
  const base = {
    id: ex.id, title: ex.title, sessions: all.length, loadedSessions: s.length,
    daysSince, rpeCoverage: round(rpeCoverage, 2),
    history: all.map(x => ({ date: x.date, e1rm: x.top ? round(x.top.e1rm) : null, weight: x.top?.weight ?? null, reps: x.top?.reps ?? null, rpe: x.rpe, volume: x.volume, sets: x.sets })),
    cannotSay: ['Sleep, illness, soreness, stress and technique are not in Hevy, so they are not in this call.',
      'Estimated 1RM is a comparison tool across your own sessions, not a measured max.'],
  };

  // ---- Abstain, precisely -------------------------------------------------
  const missing = [];
  if (s.length < 4) missing.push(`only ${s.length} loaded session${s.length === 1 ? '' : 's'} logged (4 needed to separate a trend from noise)`);
  if (daysSince != null && daysSince > 21) missing.push(`last session was ${daysSince} days ago, so this is history, not current form`);
  if (!s.length && all.length) missing.push('no loaded sets with weight and reps, so performance cannot be compared');
  if (missing.length) return {
    ...base, decision: 'NOT_ENOUGH_DATA', confidence: 0, confidenceLabel: 'none',
    headline: 'Not enough data to call it.',
    prescription: 'Log your next sessions as usual — weight, reps, and RPE on the top set if you can. The call appears when the evidence does.',
    evidence: [], counterEvidence: [], missing,
  };

  // Planned light/deload days are not decline. Drop clear outliers below
  // 78% of the lifter's own median and say so, instead of punishing them.
  const med = median(s.map(x => x.top.e1rm));
  const light = s.length >= 6 ? s.filter(x => x.top.e1rm < med * 0.78) : [];
  const usable = light.length && s.length - light.length >= 4 ? s.filter(x => !light.includes(x)) : s;

  // ---- Compare the lifter with themselves --------------------------------
  const recent = usable.slice(-3), prior = usable.slice(-6, -3).length >= 2 ? usable.slice(-6, -3) : usable.slice(0, -3);
  const eRecent = median(recent.map(x => x.top.e1rm));
  const ePrior = median(prior.map(x => x.top.e1rm));
  const perf = pct(eRecent, ePrior);
  const best = Math.max(...s.map(x => x.top.e1rm));
  const offBest = pct(recent[recent.length - 1].top.e1rm, best);
  const rpeRecent = mean(recent.map(x => x.rpe).filter(v => v != null));
  const rpePrior = mean(prior.map(x => x.rpe).filter(v => v != null));
  const rpeDrift = rpeRecent != null && rpePrior != null ? rpeRecent - rpePrior : null;
  const volRecent = mean(recent.map(x => x.volume)), volPrior = mean(prior.map(x => x.volume));
  const volChange = pct(volRecent, volPrior);
  const failureRate = mean(recent.map(x => x.sets ? x.failureSets / x.sets : 0));
  const gaps = s.slice(1).map((x, i) => (x.t - s[i].t) / DAY);
  const typicalGap = median(gaps);
  const declining = recent.length === 3 && recent[2].top.e1rm < recent[1].top.e1rm && recent[1].top.e1rm <= recent[0].top.e1rm;

  const evidence = [], counter = [];
  let fatigue = 0, progress = 0;
  const say = (list, text) => list.push(text);

  if (perf <= -2.5) { fatigue += 2; say(evidence, `Top-set performance is down ${Math.abs(round(perf))}% versus your previous block (median of 3 vs median of 3, so one bad day cannot do this alone).`); }
  else if (perf >= 1.5) { progress += 2; say(evidence, `Top-set performance is up ${round(perf)}% versus your previous block.`); }
  else say(evidence, `Top-set performance is flat (${perf >= 0 ? '+' : ''}${round(perf)}% versus your previous block).`);

  if (rpeDrift != null && rpeDrift >= 0.75 && perf < 1.5) { fatigue += 2; say(evidence, `The same work costs more: average RPE rose ${round(rpeDrift, 2)} points while performance did not rise with it.`); }
  else if (rpeDrift != null && rpeDrift <= -0.5) { progress += 1; say(counter, `RPE fell ${Math.abs(round(rpeDrift, 2))} points — the work is getting cheaper, not harder.`); }
  if (rpeCoverage < 0.5) say(counter, `RPE is logged in only ${Math.round(rpeCoverage * 100)}% of sessions, so effort is partly invisible here.`);

  if (declining) { fatigue += 1; say(evidence, 'Three sessions in a row have stepped down, not one outlier.'); }
  if (failureRate >= 0.34) { fatigue += 1; say(evidence, `${Math.round(failureRate * 100)}% of recent working sets were taken to failure.`); }
  if (volChange >= 25 && perf < 0) { fatigue += 1; say(evidence, `Volume jumped ${round(volChange, 0)}% while performance fell — more work, less result.`); }
  if (offBest >= -1) { progress += 1; say(counter, 'Your latest top set is within 1% of your best ever on this lift.'); }
  if (light.length && usable !== s) say(counter, `${light.length} session(s) far below your own median were treated as planned light days and left out of the trend.`);
  if (typicalGap && daysSince > typicalGap * 2 && daysSince <= 21) say(counter, `You have already had ${daysSince} days away from this lift (typical gap ${round(typicalGap, 0)}), so some recovery is banked.`);

  // ---- Confidence from completeness, not from the answer -----------------
  let conf = 0.25
    + Math.min(s.length, 10) / 10 * 0.25
    + rpeCoverage * 0.25
    + (daysSince <= 7 ? 0.15 : daysSince <= 14 ? 0.08 : 0);
  conf = Math.min(conf, 0.88); // logged training never earns certainty

  const topW = recent[recent.length - 1].top.weight;
  const topReps = recent[recent.length - 1].top.reps;
  const inc = topW >= 60 ? 2.5 : topW >= 25 ? 1.25 : 0.5;
  let decision, headline, prescription;

  if (fatigue >= 4 && progress <= 1) {
    decision = 'DELOAD';
    headline = 'Deload this lift — the evidence converges.';
    prescription = `One light session: top set around ${round(topW * 0.65 / 2.5, 0) * 2.5} kg (about 65% of ${topW} kg), half your usual working sets, nothing above RPE 7, no failure sets. Then retest ${topW} kg and let the result, not hope, decide.`;
  } else if (progress >= 2 && fatigue <= 1) {
    decision = 'PUSH';
    headline = 'Push — small, and only this lift.';
    prescription = topReps >= 8
      ? `Add the smallest increment: ${round(topW + inc, 2)} kg for the top set, keep the rest of the session unchanged. Changing one variable is what makes next week readable.`
      : `Keep ${topW} kg and earn one more rep on the top set first. At ${topReps} reps, a rep is a cleaner signal than a jump in load.`;
  } else {
    decision = 'REPEAT';
    headline = 'Repeat it. The data does not justify either extreme.';
    prescription = `Same top weight (${topW} kg), same sets, log RPE on every working set. A repeat with complete data is worth more than a deload guessed from a flat week.`;
    if (fatigue >= 2) prescription += ' If performance drops again with RPE up, that becomes a deload case.';
  }

  return {
    ...base, decision, headline, prescription, evidence, counterEvidence: counter, missing: [],
    confidence: round(conf, 2), confidenceLabel: conf >= 0.75 ? 'good' : conf >= 0.6 ? 'moderate' : 'low',
    metrics: { perfPct: round(perf), rpeDrift: round(rpeDrift, 2), volumePct: round(volChange, 0), failureRate: round(failureRate, 2), fatigueSignals: fatigue, progressSignals: progress, bestE1rm: round(best), typicalGapDays: round(typicalGap, 0) },
  };
}

function analyse(workouts, now = Date.now()) {
  const lifts = sessionsFor(workouts, now).map(e => analyseExercise(e, now))
    .sort((a, b) => (b.loadedSessions - a.loadedSessions) || (a.daysSince - b.daysSince));
  return {
    generatedAt: new Date(now).toISOString(),
    workouts: (workouts || []).length,
    lifts,
    summary: {
      push: lifts.filter(l => l.decision === 'PUSH').length,
      repeat: lifts.filter(l => l.decision === 'REPEAT').length,
      deload: lifts.filter(l => l.decision === 'DELOAD').length,
      notEnoughData: lifts.filter(l => l.decision === 'NOT_ENOUGH_DATA').length,
    },
    disclaimer: 'Training-log analysis, not medical advice. Pain is a reason to stop and get assessed, whatever this page says.',
  };
}
module.exports = { analyse, analyseExercise, sessionsFor, est1rm };
