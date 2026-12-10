import { reactive } from "vue";

/**
 * The sub-screen each view of the sidebar shows, by the name it gives the guide (App.vue's mode, then the
 * sub-screen's name in src/services/guide/tours.js's VIEW_TOURS). The "Guided tour" control starts the tour
 * of that sub-screen. A view without sub-screens names none.
 */
export const viewScreens = reactive({});

/** Says which sub-screen a view shows now. */
export function showScreen(view, screen) {
  viewScreens[view] = screen;
}
