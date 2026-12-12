// The product's typeface for a document main prints. The page is self-contained and may ask the network for
// nothing, so it is handed the bundled file itself, as a data URL; the file is only loaded when a document is
// printed. A print never waits on it: if it cannot be read, the page prints in the system's typeface.
let face;
export const pageTypeface = () => (face ??= import("../../assets/fonts/FiraSans-Regular.ttf?inline").then((file) => String(file.default || "")).catch(() => { face = undefined; return ""; }));
