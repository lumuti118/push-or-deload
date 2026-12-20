'use strict';
/* Synthetic demo histories. Labelled synthetic everywhere they appear.
   Shapes match the Hevy API workout response (exercises[].sets[],
   weight_kg, reps, rpe, type) so the demo exercises the real engine. */
const DAY = 86400000;
function workout(daysAgo, title, exTitle, id, sets, now) {
  const t = new Date(now - daysAgo * DAY);
  return { id: `demo-${id}-${daysAgo}`, title, start_time: t.toISOString(),
    end_time: new Date(t.getTime() + 3600000).toISOString(),
    exercises: [{ index: 0, title: exTitle, exercise_template_id: id, supersets_id: null, notes: '',
      sets: sets.map((s, i) => ({ index: i, type: s[3] || 'normal', weight_kg: s[0], reps: s[1], rpe: s[2] ?? null, distance_meters: null, duration_seconds: null })) }] };
}
const W = (w, r, rpe, extra = []) => [[w * 0.5, 8, null, 'warmup'], [w, r, rpe], [w * 0.9, Math.max(r, 5), rpe ? Math.min(10, rpe + 0.5) : null], [w * 0.9, Math.max(r - 1, 4), rpe ? Math.min(10, rpe + 0.5) : null], ...extra];

function demo(name = 'mixed', now = Date.now()) {
  // Squat: performance down, RPE up, failure sets -> converging deload case
  const squat = [
    [38, 140, 5, 7.5], [31, 142.5, 5, 8], [24, 145, 5, 8],
    [17, 145, 4, 9], [10, 142.5, 4, 9.5], [3, 140, 3, 10],
  ].map(([d, w, r, rpe], i) => workout(d, 'Legs', 'Squat (Barbell)', 'DEMO-SQUAT',
      W(w, r, rpe, i >= 3 ? [[w * 0.8, 6, 10, 'failure'], [w * 0.8, 5, 10, 'failure']] : []), now));
  // Bench: rising, RPE stable -> push
  const bench = [
    [36, 82.5, 6, 8], [29, 85, 6, 8], [22, 85, 7, 8.5],
    [15, 87.5, 7, 8.5], [8, 90, 7, 8.5], [2, 90, 8, 8.5],
  ].map(([d, w, r, rpe]) => workout(d, 'Push', 'Bench Press (Barbell)', 'DEMO-BENCH', W(w, r, rpe), now));
  // Deadlift: one bad day inside a flat block -> must NOT deload
  const dead = [
    [35, 180, 4, 8.5], [28, 182.5, 4, 8.5], [21, 182.5, 4, 9],
    [14, 182.5, 4, 8.5], [7, 170, 3, 9.5], [1, 182.5, 4, 9],
  ].map(([d, w, r, rpe]) => workout(d, 'Pull', 'Deadlift (Barbell)', 'DEMO-DEAD', W(w, r, rpe), now));
  // Row: two sessions, no RPE -> abstain
  const row = [[9, 60, 10, null], [2, 62.5, 9, null]]
    .map(([d, w, r, rpe]) => workout(d, 'Pull', 'Bent Over Row (Barbell)', 'DEMO-ROW', W(w, r, rpe), now));
  // Overhead press: enough sessions but stale -> abstain on recency
  const ohp = [[70, 50, 6, 8], [63, 52.5, 6, 8.5], [56, 52.5, 5, 9], [49, 50, 5, 9], [42, 50, 4, 9.5]]
    .map(([d, w, r, rpe]) => workout(d, 'Push', 'Overhead Press (Barbell)', 'DEMO-OHP', W(w, r, rpe), now));

  const all = { mixed: [...squat, ...bench, ...dead, ...row, ...ohp], squat, bench, dead, row, ohp };
  return all[name] || all.mixed;
}
module.exports = { demo };
