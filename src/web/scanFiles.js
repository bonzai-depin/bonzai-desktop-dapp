// The web's material scans: the same files as the desktop's, by the same names, served as
// web-sized WebP from /materials and fetched only when a scene uses them.
import files from 'virtual:bonzai-web-materials';

const bundled = new Set(files);
/** The address of one map of one scan, or undefined when it is not bundled. */
export const scanUrl = file => (bundled.has(file) ? `${import.meta.env.BASE_URL}materials/${file.replace(/\.jpg$/, '.webp')}` : undefined);
