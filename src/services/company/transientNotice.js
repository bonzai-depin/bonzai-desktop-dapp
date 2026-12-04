/**
 * How long a confirmation stays on screen.
 *
 * "Enregistré dans le dossier." answers the action just taken. It does not belong to the next
 * screen: left in place, it reads there as the result of something that screen never did. So a
 * confirmation goes when the person moves to another view, and by itself after a few seconds. An
 * error stays until it is dismissed or the view changes: it still has to be read.
 */
import { watch } from "vue";

export const NOTICE_SECONDS = 6;

/**
 * @param notice  ref of the message shown
 * @param error   ref, true when the message is an error
 * @param view    ref of the view the message was produced in
 * @returns a function that stops the timer and the watchers
 */
export function useTransientNotice(notice, error, view, { seconds = NOTICE_SECONDS } = {}) {
  let timer = null;
  const drop = () => { if (timer) clearTimeout(timer); timer = null; };
  const stopNotice = watch([notice, error], ([text, failed]) => {
    drop();
    if (text && !failed) timer = setTimeout(() => { timer = null; notice.value = ""; }, seconds * 1000);
  }, { flush: "sync" });
  const stopView = watch(view, () => { drop(); notice.value = ""; error.value = false; }, { flush: "sync" });
  return () => { drop(); stopNotice(); stopView(); };
}
