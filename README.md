# Memory Allocation Visualizer

Step through contiguous memory allocation in the browser. Jobs arrive and finish, a policy (first, best, worst or next fit) picks a hole for each one, and you can watch free memory break up into smaller holes. You can also pick each hole yourself.

To use it, download [`dist/memory-visualizer.html`](dist/memory-visualizer.html) and open it in a browser. It's one file and works offline.

![The page partway through an example: job G waits because 45 is free but split into three holes of 15](docs/screenshot.png)

Made with Claude Opus 5.5.

## Development

Needs Node.js 20 or newer.

```sh
npm install
npm test
npm run build    # writes dist/memory-visualizer.html
```

The code is in `src/`: `memory.js` is the memory map, `policies.js` the fit rules, `simulate.js` runs the jobs and keeps every step, and `view.js` and `main.js` draw the page. `tools/build.js` puts it all into the one HTML file. After a change, rebuild and open the built file.
