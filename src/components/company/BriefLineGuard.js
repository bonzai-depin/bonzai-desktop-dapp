/**
 * One line of a brief, drawn inside its own guard (review 37).
 *
 * A line whose records the screen could not word threw while it was drawn, and took the whole brief with it: the
 * heading counted a decision the owner could no longer open, or the view read on for good. A line that cannot be drawn
 * now says so in its place, and every other line shows. `unread` is a line the reading already found unreadable
 * (src/shared/briefShape.js).
 *
 * The line is drawn by an inner component, so what its drawing throws reaches this guard as the error of a child. Only
 * a drawing is answered here: a decision that fails (a click, a watcher) is reported where it always was, and the line
 * stays on screen. A new reading of the brief (another `line`) is drawn afresh.
 */
import { defineComponent, h, onErrorCaptured, ref, watch } from "vue";

// What Vue calls the moment an error was thrown: words while developing, a numbered reference once built.
const DRAWING = new Set(["setup function", "render function", "component update", "beforeCreate hook", "created hook", "beforeMount hook", "mounted hook", "beforeUpdate hook", "updated", "vnode hook", "directive hook"]);
const DRAWING_CODES = new Set(["0", "1", "15", "bc", "c", "bm", "m", "bu", "u", "7", "8"]);
export const whileDrawing = (info) => DRAWING.has(info) || DRAWING_CODES.has(String(info).split("#runtime-")[1]);

const Drawn = (_props, { slots }) => slots.default?.();

export default defineComponent({
  name: "BriefLineGuard",
  props: { line: { type: Object, default: null }, unread: { type: Boolean, default: false }, said: { type: String, required: true } },
  setup(props, { slots }) {
    const failed = ref(false);
    watch(() => props.line, () => { failed.value = false; });
    onErrorCaptured((_error, _instance, info) => {
      if (!whileDrawing(info)) return true;
      failed.value = true;
      return false;
    });
    return () => (props.unread || failed.value
      ? h("p", { class: "brief-line__unread", role: "status" }, [h("span", { class: "material-symbols-outlined", "aria-hidden": "true" }, "error"), h("span", props.said)])
      : h(Drawn, null, slots));
  },
});
