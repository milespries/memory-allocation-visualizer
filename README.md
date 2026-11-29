# Memory Allocation Visualizer

A browser visualizer for **contiguous memory allocation with dynamic partitions**, the way an operating systems course teaches it: every job needs one unbroken block of memory, jobs come and go, and free memory breaks into holes.

The whole program is one HTML file, `dist/memory-visualizer.html`. Download it and open it in any browser. It works offline, installs nothing, and sends nothing anywhere.

## What it does

- **Step through a list of jobs**, forward and back. Each step shows the memory map, which holes the policy checked and in what order, where the job went, and why.
- **Placement policies:** first fit, best fit, worst fit and next fit.
- **Your own policy:** write a small JavaScript `choose(holes, job, info)` function in the page and run it like the built-in ones. Or pick **You choose** and click the hole yourself.
- **When no hole fits**, the job either waits in line (and gets another try whenever a job finishes) or the oldest job in memory is removed until it fits.
- **Memory over time:** every step as a thin strip, so you can see fragmentation build up.
- **Compare policies:** the same jobs run with every policy, with waits or removals, holes, largest hole and external fragmentation.
- Edit the job list as text (`A 15`, `A done`), add jobs from the memory view, or click a job to finish it. Set the memory size and how much the OS keeps.

It replaces an older Java applet simulator that no longer runs in browsers.

## Working on it

Needs only [Node.js](https://nodejs.org/) 20 or newer. There are no dependencies to install.

```sh
npm test         # run the tests
npm run build    # write dist/memory-visualizer.html
```

Edit the files in `src/`, then build and open `dist/memory-visualizer.html`. (The files in `src/` use JavaScript modules, which browsers don't load from a plain file, so open the built file rather than `src/index.html`.)

| File | What it does |
|---|---|
| `src/memory.js` | The memory map: blocks, holes, placing and freeing jobs, summary numbers |
| `src/policies.js` | First, best, worst and next fit, and compiling a policy you write |
| `src/workload.js` | Reading the job list text, built-in examples, random job lists |
| `src/simulate.js` | Running the jobs one event at a time and keeping every step |
| `src/view.js` | Drawing the memory bar, explanation, numbers, history and comparison |
| `src/main.js` | Connecting the page controls to the rest |
| `tools/build.js` | Putting the page, CSS and JavaScript into one file |
| `test/` | Tests for memory, the policies and the simulator |

The allocation logic (`memory.js`, `policies.js`, `workload.js`, `simulate.js`) doesn't touch the page at all, so it is tested directly in Node.

## Choices

- **Plain HTML, CSS and JavaScript, no framework.** The page is small, and standard browser features will keep working for a long time without updates. The CSS sticks to features every current browser has supported for years.
- **A short build script instead of a bundler.** It joins the modules into one readable, unminified script and checks that it only sees the simple `import` and `export` forms it understands. With no dependencies, there is nothing to update or break.
- **The simulator reruns from the start on every change.** Even a few hundred events take a moment, and it keeps every step, which makes stepping backward and editing anywhere in the list simple.

## How it was made

Made with Claude Opus 5.5.
