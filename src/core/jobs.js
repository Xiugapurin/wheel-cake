// Work that is too long for one frame, written as generators and run a slice at a time, in order.
const queue = [];
// Work nothing waits for. It has a line of its own, so that finishJob() never has to go through it.
const idle = [];

// Longest a frame's worth of queued work has taken, and the longest wait for a job needed at once (ms).
export const jobStats = { slice: 0, forced: 0 };

export function enqueue(gen, done) {
  const job = { gen, done, state: 'waiting' };
  queue.push(job);
  return job;
}
export function enqueueIdle(gen, done) { idle.push({ gen, done }); }
export function drop(job) { if (job && job.state === 'waiting') job.state = 'dropped'; }

function complete(job, value) { job.state = 'done'; job.done(value); }

// Runs queued work for about `ms` milliseconds; idle work gets what the queue leaves of that.
export function runJobs(ms) {
  const t0 = performance.now();
  while (queue.length && performance.now() - t0 < ms) {
    const job = queue[0];
    if (job.state !== 'waiting') { queue.shift(); continue; }
    let r;
    do r = job.gen.next(); while (!r.done && performance.now() - t0 < ms);
    if (r.done) { queue.shift(); complete(job, r.value); }
  }
  while (!queue.length && idle.length && performance.now() - t0 < ms) {
    const r = idle[0].gen.next();
    if (r.done) idle.shift().done(r.value);
  }
  if (queue.length || performance.now() - t0 > 0.2) jobStats.slice = Math.max(jobStats.slice, performance.now() - t0);
}

// Finishes a job now. Everything queued before it goes first: jobs share scratch memory.
export function finishJob(job) {
  const t0 = performance.now();
  while (job.state === 'waiting') {
    const j = queue.shift();
    if (j.state === 'waiting') complete(j, runThrough(j.gen));
  }
  jobStats.forced = Math.max(jobStats.forced, performance.now() - t0);
}
export function runThrough(gen) { for (;;) { const r = gen.next(); if (r.done) return r.value; } }
