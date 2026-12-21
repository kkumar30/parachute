// The Pages build supplies a public project token. Local copies and SDK consumers
// never load PostHog. Keep this page independent of other sites under github.io.
(() => {
  const { token, host } = document.currentScript.dataset;
  if (!token || !host || location.origin !== "https://kkumar30.github.io" ||
      !/^\/parachute\/(index\.html)?$/.test(location.pathname) ||
      navigator.globalPrivacyControl || navigator.doNotTrack === "1") return;

  const milestones = [25, 50, 75, 90, 100];
  const waiting = [];
  let client;
  function track(event, properties) {
    if (!client) {
      if (waiting.length < 50) waiting.push([event, properties]);
      return;
    }
    try {
      // Dispatch outbound clicks immediately, even when they unload the page.
      const options = event === "parachute_cta_click" ?
        { transport: "sendBeacon", send_instantly: true } : undefined;
      client.capture(event, properties, options);
    } catch { /* Analytics must never interfere with navigation. */ }
  }

  function onClick(e) {
    if (e.type === "auxclick" && e.button !== 1) return;
    const control = e.target.closest(e.type === "auxclick" ? "a[data-cta]" : "[data-cta]");
    if (control) track("parachute_cta_click", { cta: control.dataset.cta });
  }
  document.addEventListener("click", onClick, true);
  document.addEventListener("auxclick", onClick, true);

  // Count the furthest position reached after manual downward input. An autoplay
  // frame, chapter jump or keyboard focus change disarms the scroll listener.
  let manual = false;
  let previous = window.scrollY;
  const arm = () => { manual = true; };
  const disarm = () => { manual = false; };
  window.addEventListener("parachute:seek", disarm);
  window.addEventListener("resize", disarm);
  window.addEventListener("wheel", arm, { passive: true });
  window.addEventListener("touchmove", arm, { passive: true });
  window.addEventListener("pointerdown", e => {
    if (e.clientX >= document.documentElement.clientWidth) arm();
    else disarm();
  });
  window.addEventListener("keydown", e => {
    if (["ArrowDown", "PageDown", "End", " "].includes(e.key)) arm();
    else disarm();
  });
  window.addEventListener("scroll", () => {
    const y = window.scrollY, down = y > previous;
    previous = y;
    if (!manual || !down || !milestones.length || document.hidden) return;
    const range = document.documentElement.scrollHeight - window.innerHeight;
    if (range <= 0) return;
    const depth = y >= range - 1 ? 100 : Math.floor(100 * y / range);
    while (milestones.length && depth >= milestones[0]) {
      track("parachute_scroll_depth", { percent: milestones.shift() });
    }
  }, { passive: true });

  // Visibility is distinct from scrolling, e.g. a link straight to the guide.
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        track("parachute_section_view", { section: entry.target.dataset.section });
      }
    }, { rootMargin: "0px 0px -12% 0px" });
    document.querySelectorAll("[data-section]").forEach(el => observer.observe(el));
  }

  const script = document.createElement("script");
  script.src = host.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js";
  script.async = true;
  script.crossOrigin = "anonymous";
  script.onload = () => {
    window.posthog?.init(token, {
      api_host: host,
      defaults: "2026-08-30",
      persistence: "sessionStorage",
      persistence_name: "parachute_site",
      person_profiles: "never",
      capture_pageview: true,
      capture_pageleave: true,
      autocapture: { dom_event_allowlist: ["click"], css_selector_allowlist: ["a[data-cta]"] },
      mask_all_text: true,
      mask_all_element_attributes: true,
      disable_session_recording: true,
      disable_surveys: true,
      disable_feature_flags: true,
      disable_external_dependency_loading: true,
      advanced_disable_decide: true,
      disable_scroll_properties: true,
      before_send(data) {
        if (!data) return null;
        const p = data.properties;
        p.site = "parachute";
        p.$current_url = location.origin + location.pathname;
        if (p.$referrer) p.$referrer = p.$referring_domain;
        return data;
      },
      loaded(instance) {
        client = instance;
        for (const args of waiting.splice(0)) track(...args);
      },
    });
  };
  document.head.append(script);
})();
