<template>
  <div class="bz-more" :class="{ 'is-open': open, 'bz-more--start': align === 'start' }" @keydown="onKey" @focusout="onFocusOut">
    <button ref="trigger" v-tip="open ? null : tip" type="button" class="bz-more__trigger" aria-haspopup="menu" :aria-expanded="open ? 'true' : 'false'" @click="toggle">
      <span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span><span class="bz-more__label">{{ label }}</span><span v-if="count" class="bz-metric">{{ count }}</span>
    </button>
    <div v-if="open" ref="menu" class="bz-more__menu" role="menu" :aria-label="label">
      <button v-for="item in items" :key="item.key" type="button" role="menuitem" :data-tour="item.tour" :aria-current="item.current ? 'page' : undefined" @click="choose(item)">
        <span v-if="item.dot" class="status-dot" :class="item.dot" aria-hidden="true"></span>
        <span v-else class="material-symbols-outlined" aria-hidden="true">{{ item.icon }}</span>
        <span class="bz-more__text"><span class="bz-more__name">{{ item.label }}</span><small v-if="item.text">{{ item.text }}</small></span>
        <span v-if="item.badge" class="bz-metric">{{ item.badge }}</span>
      </button>
    </div>
  </div>
</template>

<script>
/**
 * The menu at the end of a row that holds what the row has no room for.
 *
 * It is a tab like the others for the keyboard and a screen reader: a labelled button that says
 * it opens a menu and whether it is open. Each entry shows the name, what the view is for and its
 * count, so nothing is lost by being here. Arrows move, Escape closes and gives focus back.
 * Props: label, icon, count (what the hidden entries count together), tip, align ("end" or
 * "start"), items [{ key, label, icon | dot, text, badge, current, tour }]. Emits `select(item)`.
 */
import { ref, nextTick, onBeforeUnmount } from "vue";
import { vTip } from "../../services/company/guide/tooltip.js";

export default {
  name: "OverflowMenu",
  directives: { tip: vTip },
  props: {
    label: { type: String, required: true },
    icon: { type: String, default: "more_horiz" },
    count: { type: Number, default: 0 },
    tip: { type: [String, Object], default: null },
    align: { type: String, default: "end" },
    items: { type: Array, default: () => [] },
  },
  emits: ["select"],
  setup(props, { emit }) {
    const open = ref(false), trigger = ref(null), menu = ref(null);
    const entries = () => [...(menu.value?.querySelectorAll('[role="menuitem"]') || [])];
    const outside = (event) => { if (!trigger.value?.parentElement?.contains(event.target)) close(false); };
    // The menu opens under its button and never leaves the bar it belongs to, nor the window.
    function keepInside() {
      const el = menu.value;
      if (!el) return;
      el.style.transform = "";
      const box = el.getBoundingClientRect(), bar = el.closest("[data-menu-bounds]")?.getBoundingClientRect();
      const left = Math.max(8, bar ? bar.left : 8), right = Math.min(window.innerWidth - 8, bar ? bar.right : Infinity);
      const dx = box.right > right ? right - box.right : box.left < left ? left - box.left : 0;
      if (dx) el.style.transform = `translateX(${Math.round(Math.max(dx, left - box.left))}px)`;
    }
    function close(focus = true) {
      if (!open.value) return;
      open.value = false;
      document.removeEventListener("pointerdown", outside, true);
      if (focus) trigger.value?.focus({ preventScroll: true });
    }
    async function toggle() {
      if (open.value) return close();
      open.value = true;
      document.addEventListener("pointerdown", outside, true);
      await nextTick();
      keepInside();
      (entries().find((el) => el.getAttribute("aria-current")) || entries()[0])?.focus({ preventScroll: true });
    }
    function choose(item) { close(); emit("select", item); }
    function onKey(event) {
      if (!open.value) return;
      const list = entries(), at = list.indexOf(document.activeElement);
      const go = (index) => { event.preventDefault(); list[(index + list.length) % list.length]?.focus({ preventScroll: true }); };
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === "ArrowDown") go(at + 1);
      else if (event.key === "ArrowUp") go(at - 1);
      else if (event.key === "Home") go(0);
      else if (event.key === "End") go(list.length - 1);
    }
    // Tabbing out of the menu closes it: it never stays open behind what the person is doing.
    function onFocusOut(event) { if (open.value && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(false); }
    onBeforeUnmount(() => document.removeEventListener("pointerdown", outside, true));
    return { open, trigger, menu, toggle, choose, onKey, onFocusOut };
  },
};
</script>
