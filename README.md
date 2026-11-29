# Memory Allocation Visualizer

A browser visualizer for **contiguous memory allocation with dynamic partitions**: every job needs one unbroken block of memory, jobs come and go, and free memory breaks into holes.

The whole program is one HTML file, `dist/memory-visualizer.html`. Download it and open it in any browser. It works offline and installs nothing.

## What it does

- **Step through a list of jobs**, forward and back. Each step shows the memory map, which holes the policy checked and in what order, where the job went, and why.
- **Placement policies:** first fit, best fit, worst fit and next fit.
- **Your own policy:** write a small JavaScript `choose(holes, job, info)` function in the page and run it like the built-in ones. Or pick **You choose** and click the hole yourself.
- **Guess first:** before each job is placed, click the hole you think the policy will pick, and keep score.
- **When no hole fits**, the job either waits in line or the oldest job in memory is removed until it fits.
- **Memory over time:** every step as a thin strip, so you can see the holes build up.
- **Compare policies:** run the same jobs with every policy and see how many jobs waited or were removed, how much is free, how many holes are left and the largest hole.
- Edit the job list as text (`A 15`, `A done`), add jobs from the memory view, or click a job to finish it. Set the memory size and how much the OS keeps.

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
| `src/workload.js` | Reading the job list text, built-in examples, random job lists |
| `src/simulate.js` | Running the jobs one event at a time and keeping every step |
| `src/quiz.js` | The right answer for each Guess first question |
| `src/view.js` | Drawing the memory bar, explanation, numbers, history and comparison |
| `src/main.js` | Connecting the page controls to the rest |
| `tools/build.js` | Bundling the JavaScript with esbuild and putting it and the CSS into one HTML file |
| `test/` | Tests for memory, the policies and the simulator |

There is no framework; the page is small enough not to need one. The simulator reruns from the start on every change (a few hundred events take a few milliseconds), which makes stepping backward and editing anywhere in the list simple.

## How it was made

Made with Claude Opus 5.5.
