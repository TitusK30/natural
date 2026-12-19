// Touch behavior borrowed from Finance OS: frozen page behind sheets, pull-down-to-close sheets,
// swipe-to-reveal rows, pull-to-refresh, edge swipe for the side menu, and keyboard-friendly inputs.

// A light tap you can feel. Android has navigator.vibrate; iPhone (iOS 18+) has no vibrate API, but toggling a
// native switch control gives the system's own haptic tick, so a hidden switch is clicked instead.
export function haptic() {
  if (navigator.vibrate) { navigator.vibrate(8); return; }
  const label = document.createElement("label");
  label.ariaHidden = "true";
  label.style.display = "none";
  label.dataset.haptic = "1";
  const input = Object.assign(document.createElement("input"), { type: "checkbox" });
  input.setAttribute("switch", "");
  label.appendChild(input);
  document.head.appendChild(label);
  label.click();
  label.remove();
}

const SHEET_EASE = "cubic-bezier(0.32, 0.72, 0, 1)"; // the curve iOS uses for its own sheets

// Slides a sheet away, fades its backdrop, then removes it. Used by the close button, the backdrop and the drag.
export function dismissSheet(holder) {
  if (!holder || holder.dataset.closing) return;
  holder.dataset.closing = "1";
  holder.id = "sheet-closing"; // the app now treats the sheet as closed, so a new one can open straight away
  document.body.classList.remove("sheet-open");
  if (document.activeElement?.matches("input, textarea")) document.activeElement.blur();
  const sheet = holder.querySelector(".sheet");
  const backdrop = holder.querySelector(".backdrop");
  sheet.style.transition = `transform .32s ${SHEET_EASE}`;
  sheet.style.transform = "translateY(105%)";
  backdrop.style.transition = "opacity .28s ease-out";
  backdrop.style.opacity = "0";
  holder.style.pointerEvents = "none";
  setTimeout(() => holder.remove(), 320);
}

// ---- Pop-ups: the page behind is pinned in place while a sheet is open ----
function watchSheets() {
  let frozenScrollY = null;
  new MutationObserver(() => {
    const isOpen = Boolean(document.getElementById("sheet-holder") || document.getElementById("sheet-closing"));
    if (isOpen && frozenScrollY === null) {
      frozenScrollY = window.scrollY;
      Object.assign(document.body.style, { position: "fixed", top: `-${frozenScrollY}px`, left: "0", right: "0" });
      document.documentElement.style.setProperty("--frozen-y", `${frozenScrollY}px`);
    } else if (!isOpen && frozenScrollY !== null) {
      Object.assign(document.body.style, { position: "", top: "", left: "", right: "" });
      window.scrollTo(0, frozenScrollY);
      frozenScrollY = null;
    }
  }).observe(document.body, { childList: true });

  // A drag on the dimmed background never scrolls anything.
  document.addEventListener("touchmove", (event) => {
    if (event.target.classList?.contains("backdrop")) event.preventDefault();
  }, { passive: false });
}

// ---- Close a sheet by dragging its top bar down (the content itself only ever scrolls) ----
// The sheet follows the finger 1:1, resists being pulled up, the backdrop fades as it goes, and a quick flick closes it.
function watchSheetDrag() {
  let drag = null;
  document.addEventListener("touchstart", (event) => {
    const bar = event.target.closest("#sheet-holder .sheet-bar");
    if (!bar || event.touches.length !== 1 || event.target.closest("button")) return;
    const sheet = bar.closest(".sheet");
    const touch = event.touches[0];
    drag = { sheet, holder: sheet.parentElement, backdrop: sheet.parentElement.querySelector(".backdrop"), height: sheet.offsetHeight,
      startY: touch.clientY, lastY: touch.clientY, lastTime: performance.now(), speed: 0, offset: 0, armed: false };
    sheet.style.transition = "none";
    drag.backdrop.style.transition = "none";
  }, { passive: true });

  document.addEventListener("touchmove", (event) => {
    if (!drag) return;
    event.preventDefault();
    const y = event.touches[0].clientY;
    const now = performance.now();
    const instant = (y - drag.lastY) / Math.max(1, now - drag.lastTime);
    drag.speed = drag.speed * 0.4 + instant * 0.6; // smoothed so one jittery frame doesn't decide the flick
    drag.lastY = y;
    drag.lastTime = now;
    const pulled = y - drag.startY;
    drag.offset = pulled >= 0 ? pulled : -Math.sqrt(-pulled) * 2.5; // rubber band upward
    drag.sheet.style.transform = `translateY(${drag.offset}px)`;
    drag.backdrop.style.opacity = String(1 - Math.max(0, drag.offset) / drag.height * 0.9);
    const armed = drag.offset > Math.min(140, drag.height * 0.3);
    if (armed !== drag.armed) { drag.armed = armed; if (armed) haptic(); }
  }, { passive: false });

  const letGo = () => {
    if (!drag) return;
    const { sheet, holder, backdrop, offset, speed, armed } = drag;
    drag = null;
    if (armed || (offset > 24 && speed > 0.45)) return dismissSheet(holder);
    sheet.style.transition = `transform .45s ${SHEET_EASE}`;
    backdrop.style.transition = "opacity .3s";
    sheet.style.transform = "";
    backdrop.style.opacity = "";
  };
  document.addEventListener("touchend", letGo);
  document.addEventListener("touchcancel", letGo);
}

// After a drag, the lifted finger must not also "tap" whatever is underneath.
function swallowNextClick() {
  const block = (event) => {
    if (event.target.closest?.("[data-haptic]")) return; // the haptic switch's own click is not a tap
    event.stopPropagation(); event.preventDefault();
    document.removeEventListener("click", block, { capture: true });
  };
  document.addEventListener("click", block, { capture: true });
  setTimeout(() => document.removeEventListener("click", block, { capture: true }), 350);
}

// ---- Hold a calendar day to open its log straight away ----
function watchLongPress(openLog) {
  const HOLD_MS = 500;
  let timer = null, from = null;
  document.addEventListener("touchstart", (event) => {
    clearTimeout(timer);
    const cell = event.target.closest("[data-select-date]");
    if (!cell) return;
    from = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    timer = setTimeout(() => { haptic(); swallowNextClick(); openLog(cell.dataset.selectDate); }, HOLD_MS);
  }, { passive: true });
  document.addEventListener("touchmove", (event) => {
    if (timer && Math.abs(event.touches[0].clientX - from.x) + Math.abs(event.touches[0].clientY - from.y) > 10) { clearTimeout(timer); timer = null; }
  }, { passive: true });
  ["touchend", "touchcancel"].forEach((name) => document.addEventListener(name, () => { clearTimeout(timer); timer = null; }, { passive: true }));
  document.addEventListener("contextmenu", (event) => { if (event.target.closest("[data-select-date]")) event.preventDefault(); });
}

// ---- Swipe a row left to reveal Delete ----
function watchRowSwipes() {
  const REVEAL = 90, OPEN_AT = 50;
  let row = null, from = null, distance = 0, sideways = false;
  const closeAll = (except) => document.querySelectorAll(".swiped").forEach((open) => {
    if (open !== except) { open.classList.remove("swiped"); open.style.transform = ""; }
  });

  document.addEventListener("touchstart", (event) => {
    row = event.target.closest(".swipe-item");
    closeAll(row);
    if (!row) return;
    from = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    distance = 0; sideways = false;
  }, { passive: true });

  document.addEventListener("touchmove", (event) => {
    if (!row) return;
    const dx = event.touches[0].clientX - from.x, dy = event.touches[0].clientY - from.y;
    if (!sideways && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5) sideways = true;
    if (!sideways) return;
    const alreadyOpen = row.classList.contains("swiped") ? -REVEAL : 0;
    distance = Math.max(-REVEAL, Math.min(0, alreadyOpen + dx));
    row.style.transition = "none";
    row.style.transform = `translateX(${distance}px)`;
    event.preventDefault();
  }, { passive: false });

  const finish = () => {
    if (row && sideways) {
      swallowNextClick();
      row.style.transition = "";
      const open = distance <= -OPEN_AT;
      row.classList.toggle("swiped", open);
      row.style.transform = open ? `translateX(-${REVEAL}px)` : "";
      if (open) haptic();
    }
    row = null;
  };
  document.addEventListener("touchend", finish, { passive: true });
  document.addEventListener("touchcancel", finish, { passive: true });
}

// ---- Pull down at the top of the page to refresh ----
function watchPullToRefresh(onRefresh) {
  const indicator = Object.assign(document.createElement("div"), { id: "pull-indicator", hidden: true });
  document.body.appendChild(indicator);
  let startY = null, pulled = 0;
  const THRESHOLD = 80;

  document.addEventListener("touchstart", (event) => {
    const canPull = window.scrollY <= 0 && !document.getElementById("sheet-holder") && !document.body.classList.contains("drawer-open") && !event.target.closest("input, textarea, .swipe-item, .month-swipe");
    startY = canPull && event.touches.length === 1 ? event.touches[0].clientY : null;
    pulled = 0;
  }, { passive: true });

  document.addEventListener("touchmove", (event) => {
    if (startY === null) return;
    pulled = event.touches[0].clientY - startY;
    if (pulled <= 10) { indicator.hidden = true; return; }
    indicator.hidden = false;
    indicator.textContent = pulled >= THRESHOLD ? "Release to sync" : "Pull to sync";
    indicator.style.opacity = Math.min(pulled / THRESHOLD, 1);
  }, { passive: true });

  const release = async () => {
    if (startY === null) return;
    const shouldRefresh = pulled >= THRESHOLD;
    startY = null;
    if (!shouldRefresh) { indicator.hidden = true; return; }
    haptic();
    indicator.textContent = "Syncing...";
    await onRefresh();
    indicator.hidden = true;
  };
  document.addEventListener("touchend", release, { passive: true });
  document.addEventListener("touchcancel", release, { passive: true });
}

// ---- Swipe in from the left edge opens the side menu; swipe it left to close ----
function watchDrawerSwipes(openDrawer, closeDrawer) {
  let from = null;
  document.addEventListener("touchstart", (event) => {
    const touch = event.touches[0];
    const isOpen = document.body.classList.contains("drawer-open");
    from = (touch.clientX < 22 && !isOpen) || isOpen ? { x: touch.clientX, y: touch.clientY, wasOpen: isOpen } : null;
  }, { passive: true });
  document.addEventListener("touchmove", (event) => {
    if (!from) return;
    const dx = event.touches[0].clientX - from.x, dy = event.touches[0].clientY - from.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (!from.wasOpen && dx > 0) openDrawer();
    if (from.wasOpen && dx < 0) closeDrawer();
    from = null;
  }, { passive: true });
}

// ---- Typing: clear button, Enter closes the keyboard, field scrolls above the keyboard ----
export function enhanceInputs(root = document) {
  root.querySelectorAll('input[type="text"], input[type="password"], input[type="number"], textarea').forEach((field) => {
    if (field.dataset.enhanced || field.readOnly) return;
    field.dataset.enhanced = "1";
    if (field.tagName === "INPUT") field.setAttribute("enterkeyhint", "done");
    field.setAttribute("autocomplete", "off");
    const wrap = document.createElement("div");
    wrap.className = "field-wrap";
    field.replaceWith(wrap);
    wrap.appendChild(field);
    const clear = Object.assign(document.createElement("button"), { type: "button", className: "clear-x", ariaLabel: "Clear" });
    clear.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 8l8 8M16 8l-8 8"/></svg>';
    wrap.appendChild(clear);
    const sync = () => {
      clear.hidden = !field.value;
      if (field.tagName === "TEXTAREA") { field.style.height = "auto"; field.style.height = `${Math.min(field.scrollHeight, 140)}px`; }
    };
    field.addEventListener("input", sync);
    clear.addEventListener("pointerdown", (event) => event.preventDefault()); // keep the keyboard up
    clear.addEventListener("click", () => { field.value = ""; sync(); field.focus(); field.dispatchEvent(new Event("input", { bubbles: true })); });
    sync();
  });
}

function watchKeyboard() {
  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches('input[type="text"], input[type="password"], input[type="date"]')) event.target.blur();
  });
  // A tap on empty space (not on a field, button or the sheet's scrolling content) puts the keyboard away.
  document.addEventListener("touchstart", (event) => {
    if (document.activeElement?.matches("input, textarea") && !event.target.closest("input, textarea, .clear-x, #temp-sign, .sheet-bar")) document.activeElement.blur();
  }, { passive: true });

  // iOS keeps fixed elements at the bottom of the full screen, under the keyboard. Track what is really visible
  // and lift the sheet by the keyboard's height, then scroll the typed-in field into view inside the sheet.
  const viewport = window.visualViewport;
  const root = document.documentElement;
  const fit = () => {
    const keyboardHeight = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    root.style.setProperty("--viewport-height", `${viewport.height}px`);
    root.style.setProperty("--keyboard-inset", `${keyboardHeight}px`);
    const field = document.activeElement;
    if (keyboardHeight > 0 && field?.matches("input, textarea")) revealField(field);
  };
  if (viewport) { viewport.addEventListener("resize", fit); viewport.addEventListener("scroll", fit); fit(); }
  document.addEventListener("focusin", (event) => {
    if (event.target.matches("input, textarea")) setTimeout(() => revealField(event.target), 350);
  });
}

// Scrolls only the sheet's own content so the field sits in the middle of the space above the keyboard.
function revealField(field) {
  const body = field.closest(".sheet-body");
  if (!body) return;
  const fieldBox = field.getBoundingClientRect();
  const bodyBox = body.getBoundingClientRect();
  const visibleMiddle = bodyBox.top + body.clientHeight / 2;
  body.scrollTo({ top: body.scrollTop + (fieldBox.top + fieldBox.height / 2 - visibleMiddle), behavior: "smooth" });
}

export function initTouch({ onRefresh, openDrawer, closeDrawer, openLog }) {
  watchLongPress(openLog);
  watchSheets();
  watchSheetDrag();
  watchRowSwipes();
  watchPullToRefresh(onRefresh);
  watchDrawerSwipes(openDrawer, closeDrawer);
  watchKeyboard();
}
