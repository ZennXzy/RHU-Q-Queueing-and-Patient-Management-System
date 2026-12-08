(function () {
  const savedContent = new WeakMap();

  const templates = {
    cards(count = 3) {
      return Array.from({ length: count }, () => `
        <div class="rhuq-skel-card">
          <div class="rhuq-skel-card-body">
            <div class="rhuq-skeleton rhuq-skel-line md"></div>
            <div class="rhuq-skeleton rhuq-skel-pill" style="margin-bottom: 8px;"></div>
            <div class="rhuq-skeleton rhuq-skel-line sm"></div>
          </div>
          <div class="rhuq-skel-card-actions">
            <div class="rhuq-skeleton rhuq-skel-btn"></div>
            <div class="rhuq-skeleton rhuq-skel-btn"></div>
          </div>
        </div>
      `).join("");
    },

    list(count = 4) {
      return Array.from({ length: count }, () => `
        <div class="rhuq-skel-card" style="display:block;">
          <div class="rhuq-skeleton rhuq-skel-line md"></div>
          <div class="rhuq-skeleton rhuq-skel-line sm" style="margin-bottom:0;"></div>
        </div>
      `).join("");
    },

    "nav-item"() {
      return `
        <div class="rhuq-skel-nav">
          <div class="rhuq-skeleton rhuq-skel-nav-icon"></div>
          <div class="rhuq-skeleton rhuq-skel-line rhuq-skel-nav-text"></div>
        </div>
      `;
    }
  };

  function resolveTarget(target) {
    if (!target) return null;
    return typeof target === "string" ? document.querySelector(target) : target;
  }

  function show(target, options = {}) {
    const el = resolveTarget(target);
    if (!el) return;

    const variant = options.variant || el.dataset.skeleton || "cards";
    const count = Number(options.count || el.dataset.skeletonCount || 3);
    const preserve = options.preserve !== undefined ? options.preserve : el.dataset.skeletonPreserve === "true";

    if (preserve && !savedContent.has(el)) {
      savedContent.set(el, el.innerHTML);
    }

    const build = templates[variant] || templates.cards;
    el.setAttribute("aria-busy", "true");
    el.innerHTML = build(count);
  }

  function hide(target, fallbackHtml = null) {
    const el = resolveTarget(target);
    if (!el) return;

    el.removeAttribute("aria-busy");

    if (typeof fallbackHtml === "string") {
      el.innerHTML = fallbackHtml;
      savedContent.delete(el);
      return;
    }

    if (savedContent.has(el)) {
      el.innerHTML = savedContent.get(el);
      savedContent.delete(el);
    }
  }

  function initAutoSkeletons() {
    document.querySelectorAll("[data-skeleton]").forEach((el) => {
      if (el.dataset.skeletonAuto !== "false") {
        show(el);
      }
    });
  }

  window.RhuqSkeleton = {
    show,
    hide
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAutoSkeletons);
  } else {
    initAutoSkeletons();
  }
})();