// What a compiled shader works out inside a branch and reads outside it.
//
// The node renderer writes a shared value (the surface's normal, the view direction, the result of a function) into
// the shader at the place it is first read. First read inside an `If`, it is worked out only when that branch is
// taken, and whatever reads it afterwards finds what it was declared as: nothing. The picture is then wrong only
// while the branch is not taken (a dry world, for the rain's branch), which is when nobody looks at that shader.

/**
 * The names a WGSL or GLSL shader assigns inside a block and reads after it, on a path where they may never have
 * been assigned. A value assigned in every branch of an `if … else` counts as assigned before it.
 */
export function starved(shader) {
  const text = String(shader ?? ''), flow = text.slice(Math.max(0, text.lastIndexOf('// flow')));
  // One frame for each open block: its id, what was assigned straight into it, and the branches of an if … else that
  // has not ended yet.
  const frames = [{ id: 0, assigned: new Set(), chain: null }], made = new Map(), found = new Set();
  let serial = 0;
  const note = (name, frame) => { (made.get(name) ?? made.set(name, new Set()).get(name)).add(frame.id); frame.assigned.add(name); };
  const live = name => { const where = made.get(name); return frames.some(frame => where.has(frame.id)); };
  for (const raw of flow.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    const closes = line.startsWith('}'), opens = line.endsWith('{');
    if (closes && frames.length > 1) {
      const ended = frames.pop(), parent = frames.at(-1), carries = /^}\s*else\b/.test(line);
      if (carries || parent.chain) {
        const chain = parent.chain ??= { branches: [], whole: false };
        chain.branches.push(ended.assigned);
        if (carries && !/\belse\s+if\b/.test(line)) chain.whole = true;
        if (!carries) {
          // Assigned on every path through the if … else: as good as assigned before it.
          if (chain.whole) for (const name of chain.branches[0]) if (chain.branches.every(branch => branch.has(name))) note(name, parent);
          parent.chain = null;
        }
      }
    }
    if (opens) {
      if (!closes) frames.at(-1).chain = null;
      frames.push({ id: ++serial, assigned: new Set(), chain: null });
    }
    if (closes || opens) continue;
    const assign = line.match(/^(?:(?:var|let|const)\s+)?([A-Za-z_]\w*)(?:\s*:\s*[\w<>, ]+)?(?:\.\w+)?\s*=(?!=)\s*(.*)$/), read = assign ? assign[2] : line;
    for (const name of made.keys()) if (!live(name) && new RegExp(`(^|[^\\w.])${name}\\b`).test(read)) found.add(name);
    if (assign) note(assign[1], frames.at(-1));
  }
  return [...found];
}
