# Memory Allocation Visualizer

A browser visualizer for **contiguous memory allocation with dynamic partitions**: every job needs one unbroken block of memory, jobs come and go, and free memory breaks into holes.

The whole program is one HTML file, `dist/memory-visualizer.html`. Download it and open it in any browser. It works offline and installs nothing.

## What it does

Pick an example, press **Next**, and watch each job go into memory. Each step shows which holes the policy checked, in order, and which one it chose. Below the memory is a strip for every step, so you can see the holes build up over time.

- **Policies:** first fit, best fit, worst fit and next fit; **You choose** (click the hole yourself); **My policy** (write a small JavaScript `choose(holes, job, info)` function in the page).
- **Guess first:** before each job is placed, click the hole you think the policy will pick, and keep score.
- **When no hole fits**, the job either waits or the oldest job in memory is removed until it fits.
- Folded sections below hold the job list (edit it as text, add a job, or generate random jobs), a table comparing every policy on the same jobs, the policy editor and a short summary. Click a job in memory to finish it.

The examples each show one idea:

- **First fit vs best fit:** where one small job goes decides whether the next, bigger job fits.
- **Enough free, but no hole fits:** a job waits with 45 free, because the free memory is in three holes of 15 (external fragmentation).
- **Memory full: remove the oldest:** jobs never finish, so the oldest are removed to make room, sometimes two at once.

It replaces an older Java applet simulator that no longer runs in browsers.

## Working on it

Needs [Node.js](https://nodejs.org/) 20 or newer.

```sh
npm install      # once: installs esbuild, used only for the build
npm test
npm run build    # writes dist/memory-visualizer.html
```

Edit the files in `src/`, build, then open `dist/memory-visualizer.html`. (`src/index.html` uses JavaScript modules, which browsers won't load from a plain file, so open the built file.)

| File | What it does |
|---|---|
| `src/memory.js` | The memory map: blocks, holes, placing and freeing jobs |
| `src/policies.js` | First, best, worst and next fit, and compiling a policy you write |
| `src/workload.js` | Reading the job list text, the examples, random job lists |
| `src/simulate.js` | Running the jobs one event at a time and keeping every step |
| `src/quiz.js` | The right answer for each Guess first question |
| `src/view.js` | Drawing the memory bar, explanation, numbers, history and comparison |
| `src/main.js` | Connecting the page controls to the rest |
| `tools/build.js` | Bundling the JavaScript with esbuild and putting it and the CSS into one HTML file |
| `test/` | Tests, including checks that each example still shows its idea |

There is no framework; the page is small enough not to need one. The simulator reruns from the start on every change (a few hundred events take a few milliseconds), which makes stepping backward and editing anywhere in the list simple.

## How it was made

Made with Claude Opus 5.5.
