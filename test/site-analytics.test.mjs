import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../docs/assets/analytics.js", import.meta.url), "utf8");

function setup({ origin = "https://kkumar30.github.io", privacy = false } = {}) {
  const window = new EventTarget();
  const events = [];
  let sdk, options;
  const document = Object.assign(new EventTarget(), {
    documentElement: { scrollHeight: 1100 },
    currentScript: { dataset: { token: "test", host: "https://us.i.posthog.com" } },
    createElement: () => ({}),
    head: { append(node) { sdk = node; } },
  });
  window.scrollY = 0;
  window.innerHeight = 100;
  window.posthog = {
    init(_, config) {
      options = config;
      config.loaded({capture: (name, props) => events.push([name, props])});
    },
  };
  runInNewContext(script, {window, document, navigator: {globalPrivacyControl: privacy},
    location: {origin, pathname: "/parachute/"}});
  return {
    sdk, events, document, window, options: () => options,
    scroll(y) { window.scrollY = y; window.dispatchEvent(new Event("scroll")); },
  };
}

test("local pages and opted-out visitors never request analytics", () => {
  assert.equal(setup({origin: "http://localhost"}).sdk, undefined);
  assert.equal(setup({privacy: true}).sdk, undefined);
});

test("one event per scroll milestone, excluding autoplay and shortcut jumps", () => {
  const {scroll, window, events, sdk} = setup();
  scroll(600);
  window.dispatchEvent(new Event("wheel"));
  scroll(610);
  window.dispatchEvent(new Event("parachute:seek"));
  scroll(1000);
  sdk.onload();
  assert.deepEqual(events.map(([,p]) => p.percent), [25, 50]);
  window.dispatchEvent(new Event("touchmove"));
  scroll(0);
  scroll(1000);
  scroll(0);
  scroll(1000);
  assert.deepEqual(events.map(([,p]) => p.percent), [25, 50, 75, 90, 100]);
});

test("pageviews and outbound clicks carry the site label without the query string", () => {
  const {sdk, events, document, options} = setup();
  sdk.onload();
  for (const name of ["$pageview", "parachute_cta_click"]) {
    const {properties} = options().before_send({event: name, properties: {$current_url: "https://example.com/?secret=123"}});
    assert.equal(properties.site, "parachute");
    assert.equal(properties.$current_url, "https://kkumar30.github.io/parachute/");
  }
  document.closest = () => ({dataset: {cta: "github_header"}});
  document.dispatchEvent(new Event("click"));
  assert.equal(events.length, 1);
  assert.equal(events[0][0], "parachute_cta_click");
  assert.equal(events[0][1].cta, "github_header");
});

test("copy buttons report only the CTA name and ignore middle clicks", () => {
  const {sdk, events, document} = setup();
  sdk.onload();
  document.closest = selector => selector === "[data-cta]" ?
    {dataset: {cta: "copy_prompt_guide"}, textContent: "private"} : null;
  document.dispatchEvent(new Event("click"));
  document.dispatchEvent(Object.assign(new Event("auxclick"), {button: 1}));
  assert.equal(events.length, 1);
  assert.equal(events[0][0], "parachute_cta_click");
  assert.deepEqual(Object.entries(events[0][1]), [["cta", "copy_prompt_guide"]]);
});
