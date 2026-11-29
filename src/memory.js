// The memory map.
//
// Memory is a list of blocks in address order that covers every address
// from 0 up to the memory size, with no gaps and no overlaps. Each block is
//   { start, size, owner }
// where owner is null for a free block (a "hole"), "OS" for memory the
// operating system keeps for itself, or the name of a job.
//
// Functions here never change a list they are given. They return a new list,
// so the simulator can keep every step for stepping backward.

export const OS = 'OS';

export function createMemory(size, reserved = 0) {
  if (!Number.isInteger(size) || size < 1) {
    throw new Error('Memory size must be a whole number of at least 1.');
  }
  if (!Number.isInteger(reserved) || reserved < 0 || reserved >= size) {
    throw new Error('The OS part must be a whole number smaller than the memory size.');
  }
  const blocks = [];
  if (reserved > 0) blocks.push({ start: 0, size: reserved, owner: OS });
  blocks.push({ start: reserved, size: size - reserved, owner: null });
  return blocks;
}

export function holesOf(blocks) {
  return blocks.filter((b) => b.owner === null);
}

export function jobsOf(blocks) {
  return blocks.filter((b) => b.owner !== null && b.owner !== OS);
}

export function findJob(blocks, name) {
  return blocks.find((b) => b.owner === name) || null;
}

// Puts a job of the given size at address `at`, which must be inside a hole
// with room for the whole job. Whatever is left of the hole on either side
// stays free.
export function place(blocks, at, owner, size) {
  const i = blocks.findIndex((b) => b.owner === null && b.start <= at && at + size <= b.start + b.size);
  if (i < 0) throw new Error(`No hole has room for ${size} at address ${at}.`);
  const hole = blocks[i];
  const pieces = [];
  if (at > hole.start) pieces.push({ start: hole.start, size: at - hole.start, owner: null });
  pieces.push({ start: at, size, owner });
  const after = hole.start + hole.size - (at + size);
  if (after > 0) pieces.push({ start: at + size, size: after, owner: null });
  return [...blocks.slice(0, i), ...pieces, ...blocks.slice(i + 1)];
}

// Frees a job's block and joins it with any hole right before or after it,
// so two neighboring holes never stay separate.
export function release(blocks, owner) {
  const freed = blocks.map((b) => (b.owner === owner ? { ...b, owner: null } : b));
  const merged = [];
  for (const b of freed) {
    const last = merged[merged.length - 1];
    if (last && last.owner === null && b.owner === null) {
      merged[merged.length - 1] = { start: last.start, size: last.size + b.size, owner: null };
    } else {
      merged.push(b);
    }
  }
  return merged;
}

// Numbers that describe one moment in memory.
// "inUse" counts the OS part too, the way a memory table usually does.
// External fragmentation is the share of free memory that is outside the
// largest hole: 0 when all free memory is in one piece, close to 1 when it
// is split into many small pieces.
export function summarize(blocks) {
  const total = blocks.reduce((sum, b) => sum + b.size, 0);
  const holes = holesOf(blocks);
  const free = holes.reduce((sum, b) => sum + b.size, 0);
  const largestHole = holes.reduce((max, b) => Math.max(max, b.size), 0);
  return {
    total,
    inUse: total - free,
    free,
    holeCount: holes.length,
    largestHole,
    fragmentation: free === 0 ? 0 : 1 - largestHole / free,
  };
}
