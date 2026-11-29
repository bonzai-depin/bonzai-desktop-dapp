// The exported page carries only the scans its game uses, as data inside the
// page (`__BONZAI_GAME__.scans`, by file). A scan it does not carry is a flat
// neutral map, never a failed game and never a request to somewhere else.
const NEUTRAL = { 'normal-gl.jpg': '#8080ff', 'roughness.jpg': '#cfcfcf', 'ao.jpg': '#ffffff', 'metalness.jpg': '#000000' };
const flats = new Map();
function flat(file) {
  const colour = NEUTRAL[file.split('/').pop()] ?? '#8c8a84';
  if (!flats.has(colour)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const pen = canvas.getContext('2d');
    pen.fillStyle = colour; pen.fillRect(0, 0, 4, 4);
    flats.set(colour, canvas.toDataURL('image/png'));
  }
  return flats.get(colour);
}

export const scanUrl = file => globalThis.__BONZAI_GAME__?.scans?.[file] ?? flat(file);
