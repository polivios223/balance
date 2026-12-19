// The small bar that takes over once the page title has scrolled away, so the
// screen's name and its key figure stay in view.

const SHOW_AFTER = 96;

export function initTopbar(el) {
  const titleEl = el.querySelector(".topbar__title");
  const valueEl = el.querySelector(".topbar__value");
  let ready = false;

  const place = () => el.classList.toggle("is-on", ready && window.scrollY > SHOW_AFTER);
  window.addEventListener("scroll", place, { passive: true });
  el.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

  return {
    /** Reads the title and the figure marked `data-top` from the freshly painted screen. */
    update(viewEl) {
      const title = viewEl.querySelector(".page-head__title");
      const figure = viewEl.querySelector("[data-top]");
      ready = Boolean(title);
      el.hidden = !ready;
      if (ready) {
        titleEl.textContent = title.textContent.trim();
        // The figure is markup this app produced itself (digits and a euro sign).
        valueEl.innerHTML = figure ? `<span class="topbar__label">${figure.dataset.top}</span><span>${figure.innerHTML}</span>` : "";
        valueEl.hidden = !figure;
      }
      place();
    },
  };
}
