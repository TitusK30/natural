// Touch behavior borrowed from Finance OS: frozen page behind sheets, pull-down-to-close sheets,
// swipe-to-reveal rows, pull-to-refresh, edge swipe for the side menu, and keyboard-friendly inputs.

const haptic = () => navigator.vibrate?.(8);

// ---- Pop-ups: the page behind is pinned in place while a sheet is open ----
function watchSheets() {
  let frozenScrollY = null;
  new MutationObserver(() => {
    const isOpen = Boolean(document.getElementById("sheet-holder"));
    if (isOpen && frozenScrollY === null) {
      frozenScrollY = window.scrollY;
      Object.assign(document.body.style, { position: "fixed", top: `-${frozenScrollY}px`, left: "0", right: "0" });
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

// ---- Pull a sheet down to close it (grab bar, dimmed area, or anywhere when scrolled to the top) ----
function watchSheetDrag() {
  let drag = null;
  document.addEventListener("touchstart", (event) => {
    const holder = event.target.closest("#sheet-holder");
    if (!holder || event.touches.length !== 1 || event.target.closest("input, textarea")) return;
    const sheet = holder.querySelector(".sheet");
    const touch = event.touches[0];
    const onBackground = event.target.classList.contains("backdrop");
    const onGrabArea = !onBackground && touch.clientY - sheet.getBoundingClientRect().top <= 56;
    if (!onBackground && !onGrabArea && sheet.scrollTop > 0) return; // mid-list: scroll as usual
    drag = { sheet, holder, startX: touch.clientX, startY: touch.clientY, lastY: touch.clientY, lastTime: Date.now(), speed: 0, offset: 0, active: onBackground || onGrabArea };
    if (drag.active) sheet.style.transition = "none";
  }, { passive: true });

  document.addEventListener("touchmove", (event) => {
    if (!drag) return;
    const { clientX: x, clientY: y } = event.touches[0];
    if (!drag.active) {
      // iOS only lets the first move be stopped: down starts a close-drag, up or sideways is a normal scroll.
      if (y <= drag.startY || Math.abs(x - drag.startX) > Math.abs(y - drag.startY)) { drag = null; return; }
      drag.active = true;
      drag.sheet.style.transition = "none";
    }
    const now = Date.now();
    drag.speed = (y - drag.lastY) / Math.max(1, now - drag.lastTime);
    drag.lastY = y;
    drag.lastTime = now;
    drag.offset = Math.max(0, y - drag.startY);
    drag.sheet.style.transform = `translateY(${drag.offset}px)`;
    event.preventDefault();
  }, { passive: false });

  const letGo = () => {
    if (!drag) return;
    const { sheet, holder, offset, speed, active } = drag;
    drag = null;
    if (!active) return;
    sheet.style.transition = "transform .2s ease-out";
    if (offset > 100 || (offset > 30 && speed > 0.5)) {
      sheet.style.transform = "translateY(100%)";
      holder.style.transition = "opacity .2s";
      holder.style.opacity = "0";
      setTimeout(() => holder.remove(), 190);
    } else {
      sheet.style.transform = "";
    }
  };
  document.addEventListener("touchend", letGo);
  document.addEventListener("touchcancel", letGo);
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
    if (event.key === "Enter" && event.target.matches('input[type="text"], input[type="password"], input[type="number"]')) event.target.blur();
  });
  // A tap anywhere outside a field puts the keyboard away.
  document.addEventListener("touchstart", (event) => {
    if (document.activeElement?.matches("input, textarea") && !event.target.closest("input, textarea, .clear-x")) document.activeElement.blur();
  }, { passive: true });
  document.addEventListener("focusin", (event) => {
    if (event.target.matches("input, textarea")) setTimeout(() => event.target.scrollIntoView({ block: "center", behavior: "smooth" }), 320);
  });
  // Shrink sheets to the space left above the keyboard.
  const viewport = window.visualViewport;
  if (viewport) {
    const fit = () => document.documentElement.style.setProperty("--viewport-height", `${viewport.height}px`);
    viewport.addEventListener("resize", fit);
    fit();
  }
}

export function initTouch({ onRefresh, openDrawer, closeDrawer }) {
  watchSheets();
  watchSheetDrag();
  watchRowSwipes();
  watchPullToRefresh(onRefresh);
  watchDrawerSwipes(openDrawer, closeDrawer);
  watchKeyboard();
}
