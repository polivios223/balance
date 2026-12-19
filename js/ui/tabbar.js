// The floating bar: a glass pill with a notch that the "+" button sits in,
// and a highlight that slides to the active tab.

const NS = "http://www.w3.org/2000/svg";
const NOTCH_R = 34; // radius of the cut-out around the "+" button
const NOTCH_CY = 6; // its centre, measured down from the bar's top edge
const JOIN_Y = 16; // where the shoulder curve meets the circle

/** Outline of the bar for a given size, as an SVG path. */
export function barPath(width, height) {
  const r = height / 2;
  const cx = width / 2;
  const dx = Math.sqrt(NOTCH_R ** 2 - (JOIN_Y - NOTCH_CY) ** 2);
  const n = (v) => v.toFixed(2);
  return [
    `M ${n(r)} 0`,
    `L ${n(cx - 54)} 0`,
    `C ${n(cx - 42)} 0 ${n(cx - dx - 3)} ${n(JOIN_Y - 9)} ${n(cx - dx)} ${JOIN_Y}`,
    `A ${NOTCH_R} ${NOTCH_R} 0 0 0 ${n(cx + dx)} ${JOIN_Y}`,
    `C ${n(cx + dx + 3)} ${n(JOIN_Y - 9)} ${n(cx + 42)} 0 ${n(cx + 54)} 0`,
    `L ${n(width - r)} 0`,
    `A ${r} ${r} 0 0 1 ${n(width - r)} ${height}`,
    `L ${n(r)} ${height}`,
    `A ${r} ${r} 0 0 1 ${n(r)} 0`,
    "Z",
  ].join(" ");
}

export function initTabbar(tabbarEl) {
  const pill = tabbarEl.querySelector(".tabbar__pill");
  const glow = tabbarEl.querySelector(".tabbar__glow");
  const rim = tabbarEl.querySelector(".tabbar__rim");
  const rimPath = document.createElementNS(NS, "path");
  rim.append(rimPath);
  let active = null;

  const placeGlow = () => {
    const tab = active && pill.querySelector(`[data-tab="${active}"]`);
    glow.classList.toggle("is-on", Boolean(tab));
    if (!tab || !tab.offsetWidth) return;
    glow.style.width = `${tab.offsetWidth}px`;
    glow.style.transform = `translateX(${tab.offsetLeft}px)`;
  };

  const layout = () => {
    const width = pill.clientWidth;
    const height = pill.clientHeight;
    if (!width || !height) return;
    const d = barPath(width, height);
    pill.style.clipPath = `path("${d}")`;
    rim.setAttribute("viewBox", `0 0 ${width} ${height}`);
    rimPath.setAttribute("d", d);
    placeGlow();
  };

  new ResizeObserver(layout).observe(pill);

  // Tuck the bar in a little while reading down the page; bring it back on the way up.
  let lastY = window.scrollY;
  window.addEventListener("scroll", () => {
    const y = Math.max(0, window.scrollY);
    if (Math.abs(y - lastY) < 6) return;
    tabbarEl.classList.toggle("is-compact", y > lastY && y > 40);
    lastY = y;
  }, { passive: true });

  return {
    setActive(tab) {
      if (tab === active) return;
      active = tab;
      placeGlow();
    },
    expand: () => tabbarEl.classList.remove("is-compact"),
  };
}

let doneTimer = null;

/** Turns the "+" into a tick for a moment, to confirm something was saved. */
export function flashSaved() {
  const fab = typeof document === "undefined" ? null : document.querySelector(".fab");
  if (!fab) return;
  fab.classList.add("is-done");
  clearTimeout(doneTimer);
  doneTimer = setTimeout(() => fab.classList.remove("is-done"), 1100);
}
