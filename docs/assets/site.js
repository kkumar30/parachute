// The clipboard and the manual fallback use the same plain text.
(() => {
  const hero = document.querySelector(".agent-setup");
  const icon = hero.querySelector("svg");

  function onCopy(button, text, status, fallback) {
    const label = button.querySelector("span");
    const initial = label?.textContent;
    let reset;
    button.addEventListener("click", async () => {
      clearTimeout(reset);
      button.classList.remove("copied");
      status.textContent = "";
      status.classList.remove("show-selection");
      if (label) label.textContent = initial;
      try {
        await navigator.clipboard.writeText(text());
      } catch {
        fallback();
        return;
      }
      button.classList.add("copied");
      if (label) label.textContent = "Copied! Paste into your agent.";
      status.textContent = label?.textContent ?? "Code copied";
      reset = setTimeout(() => {
        button.classList.remove("copied");
        if (label) label.textContent = initial;
        status.textContent = "";
      }, 3000);
    });
  }

  const guide = hero.cloneNode(true);
  guide.querySelector("button").dataset.cta = "copy_prompt_guide";
  document.querySelector(".guide-intro").append(guide);
  const footer = hero.cloneNode(true);
  footer.querySelector("button").dataset.cta = "copy_prompt_bottom";
  document.querySelector(".github-link").before(footer);

  for (const setup of [hero, guide, footer]) {
    const button = setup.querySelector("button");
    const status = setup.querySelector(".copy-status");
    const fallback = setup.querySelector(".manual-copy");
    const prompt = setup.querySelector("textarea");
    fallback.hidden = true;
    button.hidden = false;
    onCopy(button, () => prompt.value, status, () => {
      button.hidden = true;
      fallback.hidden = false;
      status.textContent = "Copy blocked. Copy the selected prompt manually.";
      prompt.focus({preventScroll: true});
      prompt.select();
    });
  }

  for (const panel of document.querySelectorAll("[data-copy]")) {
    const code = panel.querySelector("code");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-code";
    button.dataset.cta = "copy_" + panel.dataset.copy;
    const name = panel.querySelector("pre")?.getAttribute("aria-label") ?? code.textContent;
    button.title = "Copy " + name;
    button.setAttribute("aria-label", button.title);
    button.append(icon.cloneNode(true));
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    status.className = "copy-status";
    panel.append(button, status);
    onCopy(button, () => code.textContent, status, () => {
      window.getSelection().selectAllChildren(code);
      status.textContent = "Code selected. Copy manually.";
      status.classList.add("show-selection");
    });
  }
})();

// The page is one small film. Scrolling moves `p` from 0 to 1 and draw(p) paints that moment.
(() => {
  const root = document.documentElement;

  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  const clamp = (n) => Math.min(1, Math.max(0, n));
  const part = (p, a, b) => clamp((p - a) / (b - a)); // how far p is from a to b
  const ease = (t) => t * t * (3 - 2 * t);
  const pop = (t) => (t <= 0 ? 0 : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2); // a little past, then back
  const mix = (a, b, t) => a + (b - a) * t;

  const story = $(".story"), scene = $(".scene"), chute = $(".chute"), list = $(".list"), agent = $(".agent");
  const beats = $$(".beat");
  const starts = [0, .12, .26, .51, .69, .88];
  const stops = [0, .222, .49, .664, .823, 1];
  const ASK = "Skip pauses of 0.75 seconds or longer.";

  // The illustrated agent is scripted. Its command goes through the release SDK.
  const commands = Parachute.createCommands({ target: () => "interview-1" });
  let preview, session, submitted;
  const command = "skip(750)";
  commands.registerAction({
    name: "skip", title: "Preview without pauses", kind: "preview",
    input: { ms: { type: "integer", minimum: 100, maximum: 5000, unit: "ms" } },
    run({ms}) {
      const cuts = clips.filter(c => c.kind === "pause" && c.seconds * 1000 >= ms);
      const removed = cuts.reduce((n, c) => n + c.seconds, 0);
      preview = {cuts, removed};
      return cuts.length + " pauses skipped";
    }
  });
  commands.registerAction({
    name: "measure", title: "Measure silence", kind: "read", input: {},
    run() {
      const total = clips.reduce((sum,c) => c.kind === "pause" ? sum+c.seconds : sum,0);
      return total.toFixed(1)+" seconds of silence";
    }
  });
  function prepare() {
    session = commands.open();
    $$(".list .row").forEach((row,i) => {
      const [title, usage] = session.signatures[i].split(" · ");
      const code = document.createElement("code");
      code.textContent = usage;
      row.replaceChildren(title, code);
    });
    submitted = false;
    preview = null;
  }
  prepare();
  const track = $(".track");
  const clips = [["talk", 3.2], ["pause", 0.8], ["talk", 4.6], ["pause", 1.4], ["talk", 4.5], ["pause", 2.2], ["talk", 3.3]].map(([kind, seconds]) => {
    const el = document.createElement("span");
    el.className = kind;
    if (kind === "talk") {
      for (let n = 0; n < Math.round(seconds * 4.2); n++) {
        const bar = document.createElement("i");
        bar.style.height = (13 + 80 * Math.abs(Math.sin(n * .77 + seconds) * Math.cos(n * .18 + seconds))) + "%";
        el.append(bar);
      }
    }
    track.append(el);
    return { el, kind, seconds };
  });

  // Keep a separate, unedited copy of the original waveform on the left.
  const left = scene.cloneNode(true);
  left.classList.add("without");
  left.querySelector(".side-label").textContent = "Without Parachute";
  left.querySelectorAll(".chute,.list,.ask,.shortcut,.receipt").forEach(el => el.remove());
  left.querySelectorAll(".track span").forEach((el,i) => el.style.width = clips[i].seconds * 5 + "%");
  scene.after(left);
  scene.querySelectorAll(".menu,.clicks,.crop").forEach(el => el.remove());
  const cursor = left.querySelector(".agent");
  const clicks = left.querySelector(".clicks");
  const shortcut = $(".shortcut");
  const mac = /mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform);
  const chord = mac ? "⇧⌘K" : "Ctrl+Shift+K";
  $$("kbd").forEach(el => el.textContent = chord);
  const hunt = [
    { x: 40, y: 58, on: ".menubar span:nth-child(1)", pop: "file" },
    { x: 114, y: 58, on: ".menubar span:nth-child(2)", pop: "edit" },
    { x: 188, y: 58, on: ".menubar span:nth-child(3)", pop: "effects" },
    { x: 170, y: 350, on: ".tools span:nth-child(2)", pop: "crop" },
    { x: 280, y: 350, on: ".tools span:nth-child(3)" },
    { x: 336, y: 58, on: ".menubar span:nth-child(5)", pop: "help" },
  ].map((s) => ({ ...s, el: left.querySelector(s.on), panel: s.pop && (s.pop === "crop" ? left.querySelector(".crop") : left.querySelector(`[data-pop="${s.pop}"]`)) }));
  hunt.forEach((s) => { if (s.panel?.classList.contains("menu")) s.panel.style.left = `${Math.min(s.x - 26, 212)}px`; });

  // Clouds: across (0-1), size, speed, and the moment each one is mid-screen.
  const clouds = [[0.06, 240, 1.2, 0.02], [0.87, 330, 2, 0.015], [0.51, 180, 1.2, -0.065], [0.4, 200, 1.6, 0.2], [0.86, 280, 2.4, 0.3], [0.1, 340, 2.6, 0.42], [0.55, 240, 1.8, 0.52], [0.9, 220, 2.2, 0.64], [0.3, 300, 2.1, 0.74], [0.02, 260, 1.3, 0.92], [0.8, 340, 1.5, 1]].map(([x, w, speed, at]) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    el.setAttribute("viewBox", "0 0 220 90"); el.setAttribute("width", w); el.setAttribute("height", w * 0.41);
    const use = document.createElementNS(el.namespaceURI, "use");
    use.setAttribute("href", "#cloud"); el.append(use); $(".clouds").append(el);
    return { el, x, w, speed, at };
  });

  const watchButton = $(".watch");
  const names = ["Introduction", "The request", "Without Parachute", "With Parachute", "The command", "Preview"];
  const dots = names.map((name,i) => {
    const dot = document.createElement("button");
    dot.ariaLabel = dot.title = name;
    dot.addEventListener("click", () => { stop(); seek(stops[i]); });
    $(".steps").append(dot);
    return dot;
  });
  let W, H, distance, hero, normal, small, pair;
  function measure() {
    W = root.clientWidth; H = $(".stage").clientHeight;
    distance = Math.max(1, story.offsetHeight - H);
    small = matchMedia("(max-width:800px) and (orientation:portrait)").matches;
    const center = W * (small ? .5 : .732);
    function fit(first) {
      const top = small ? Math.max(...(first ? [beats[0]] : beats.slice(1,2)).map(b => b.offsetTop + b.offsetHeight)) + 12 : 58;
      const bottom = H - (small || H < 600 ? 60 : 78);
      const above = first ? 306 : 110;
      const scale = Math.max(.1, Math.min((bottom - top) / (462 + above), (small ? W - 40 : W * .44) / 460, 1.65));
      return {scale, x:center - scale * 230, y:(top + bottom + (above - 450) * scale) / 2};
    }
    hero = fit(true); normal = fit(false);
    const compact = W < 680 && small;
    const captionBottom = Math.max(...beats.slice(2).map(b=>b.offsetTop+b.offsetHeight));
    const bottom = H - (small || H < 600 ? 60 : 84);
    const top = captionBottom + (compact ? 54 : 50);
    const height = compact ? 636 : 448;
    const scale = Math.min(1.38,(W-(compact ? 34:90))/960, Math.max(.12,(bottom-top)/height));
    const gap = Math.min(W*.055,74);
    pair = {scale, y:top + Math.max(0,bottom-top-height*scale)*.4,
      left:W/2-gap/2-460*scale, right:W/2+gap/2};
    story.style.setProperty("--zoom",scale);
  }
  const place = (el, x, y, rest = "") => { el.style.transform = `translate(${x}px, ${y}px) ${rest}`; };
  const show = (el, o) => { el.style.opacity = o; };
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const step = p => starts.findLastIndex(s => p >= s);
  // Anchor the SVG tip (6, 4) to the label, independent of the keys and editor scale.
  function pointAtActions(progress, startX, startY) {
    const frame = agent.parentElement;
    const box = frame.getBoundingClientRect();
    if (!box.width) return;
    const zoom = box.width / frame.offsetWidth;
    const cue = shortcut.getBoundingClientRect();
    const keys = shortcut.querySelector("kbd").getBoundingClientRect();
    const x = (mix(cue.left, keys.left, .57) - box.left) / zoom - 6;
    const y = (cue.top + cue.height / 2 - box.top) / zoom - 4;
    place(agent, mix(startX, x, progress), mix(startY, y, progress));
  }
  function draw(p, now) {
    const t = still.matches ? 0 : now / 1000, breeze = Math.sin(t*1.1);
    const active = step(p);
    beats.forEach((el,i) => {
      el.style.visibility = active === i ? "visible" : "hidden";
      el.setAttribute("aria-hidden", String(active !== i));
      if (i === active) dots[i].setAttribute("aria-current", "step");
      else dots[i].removeAttribute("aria-current");
      const fade = still.matches || !i ? 1 : ease(part(p,starts[i],starts[i]+.028));
      show(el, .65 + .35 * fade);
      place(el, 0, (1 - fade) * 15);
    });
    const split = ease(part(p,.235,.28));
    story.classList.toggle("paired",active>=2);
    show($(".storm"),split);
    for (const c of clouds) {
      place(c.el, c.x * W + Math.sin(t * 0.24 + c.w) * 45, (0.4 + (c.at - p) * c.speed * 2) * H);
      show(c.el, mix(0.8, 0.12, split));
    }

    // Keep the canopy inside the illustration even at short mobile heights.
    const away = ease(part(p, .12, .17));
    const scale = mix(mix(hero.scale, normal.scale, away),pair.scale,split);
    const dx = (1-away) * Math.sin(t*.72) * 8;
    place(scene,mix(mix(hero.x,normal.x,away)+dx,pair.right,split),mix(mix(hero.y,normal.y,away)+(1-away)*breeze*5,pair.y,split),`scale(${scale})`);
    place(left,pair.left-40*(1-split),pair.y,`scale(${pair.scale})`);
    show(left,split);
    place(chute,0,-322 - away*60,`rotate(${breeze*2.5}deg)`);
    show(chute,1-away);
    const drop = ease(part(p,.535,.593)), dismiss = ease(part(p,.832,.86));
    place(list,0,24*(1-drop)+dismiss*18);
    show(list, drop*(1-dismiss));
    show($(".ask"), part(p,.164,.18)*(1-part(p,.24,.26)));
    setText($(".words"),ASK.slice(0,Math.round(part(p,.17,.206)*ASK.length)));
    // Left: ordinary menus. Right: a visible shortcut, then a typed command.
    const q = part(p,.28,.81)*hunt.length, i = Math.min(hunt.length-1,Math.floor(q)), f = q-i;
    const from = i ? hunt[i-1] : {x:360,y:290}, at = hunt[i];
    const compact = small && W < 680;
    const spot = item => compact && item.y===350 ? 489 : item.y;
    const x = mix(from.x,at.x,ease(clamp(f/.42)));
    const y = mix(spot(from),spot(at),ease(clamp(f/.42)));
    hunt.forEach((s,n) => {
      const open = n === i && f > .46;
      s.el.classList.toggle("on",open);
      if (s.panel) show(s.panel,open ? 1 : 0);
    });
    place(cursor,x,compact && y < 80 ? y+47 : y);
    cursor.classList.toggle("flip", x>223);
    cursor.firstElementChild.style.transform = `scale(${f>.42 && f<.54 ? .78 : 1})`;
    show(cursor,part(p,.26,.3));
    const count = i + (f>.46 ? 1 : 0);
    setText(clicks.querySelector("b"),String(count));
    setText(clicks.lastChild,count===1 ? " click" : count===6 && !compact ? " clicks · still looking" : " clicks");
    show(clicks, count ? 1 : 0);
    const look = ease(part(p,.32,.455));
    show(agent,part(p,.28,.315)*(1-part(p,.54,.57)));
    agent.classList.add("flip");
    shortcut.classList.toggle("spotted",p>.4 && p<.565);
    shortcut.classList.toggle("pressed",p>.51 && p<.56);
    if (p >= .28 && p <= .57) pointAtActions(look, 78, 232);
    $(".row.first").classList.toggle("on",p>.626);
    setText($(".entry span"),command.slice(0,Math.round(part(p,.70,.80)*command.length)));
    if (p>=.832 && !submitted) {
      submitted = true;
      const current = session;
      current.submit(command).then(receipt => {
        if (session === current) setText($(".receipt b"),receipt);
      }).catch(() => {
        if (session === current) setText($(".receipt b"),"Preview unavailable");
      });
    } else if (p < .69 && submitted) prepare();

    const cut = preview ? ease(part(p,.845,.91)) : 0;
    const total = 20 - (preview?.removed || 0)*cut;
    clips.forEach(c => {
      const seconds = preview?.cuts.includes(c) ? c.seconds*(1-cut) : c.seconds;
      c.el.style.width = (seconds/20*100)+"%";
    });
    setText($(".length"),total.toFixed(1)+" s");
    setText($(".meter span"),cut ? "Preview" : "Original");
    place(left.querySelector(".playhead"), (still.matches ? .51 : (t%6)/6)*400, 0);
    place($(".playhead"), (still.matches ? .51 : (t%6)/6)*total*20, 0);
    const receipt = pop(part(p,.89,.925));
    show($(".receipt"),clamp(receipt));
    place($(".receipt"),0,(1-receipt)*40);
    $(".tools").style.visibility = p>.535 ? "hidden" : "visible";
    $(".legend").style.visibility = p>.535 && p<.86 ? "hidden" : "visible";
    setText($(".watch b"),still.matches ? active===5 ? "Restart" : "Next" : playing ? "Pause" : p>.97 ? "Replay" : p>.02 ? "Play" : "Play demo");
    setText($(".watch span"),playing ? "Ⅱ" : "▶");
  }

  // Start once at the top. Preserve deep links, restored scroll and manual input.
  let autoplayPending = !still.matches && (!location.hash || location.hash === "#start");
  let pausedAt = null;
  let playing = false, started, visible = false, frameID, shown = -1, before = 0;
  const progress = () => clamp(-story.getBoundingClientRect().top / distance);
  const seek = p => {
    // Autoplay and chapter jumps move the window without a visitor scrolling.
    window.dispatchEvent(new Event("parachute:seek"));
    window.scrollTo(0, Math.round(p*distance));
  };
  const duration = 19500;
  function play(now) {
    autoplayPending = false;
    const position = progress();
    started = now - (position > .97 ? 0 : position) * duration;
    pausedAt = null;
    playing = true;
  }
  function stop() {
    autoplayPending = false;
    if (playing) pausedAt = performance.now();
    playing = false;
    requestDraw();
  }
  function requestDraw() {
    if (visible && !frameID) frameID = requestAnimationFrame(frame);
  }
  function frame(now) {
    frameID = 0;
    if (!visible || document.hidden) return;
    if (autoplayPending) {
      autoplayPending = false;
      // Give visitors a moment to read and use the prompt before the first cut.
      if (!still.matches && progress() === 0) play(now + 3500);
    }
    if (playing) {
      const p = clamp((now-started)/duration);
      seek(p);
      if (p===1) {
        playing = false;
        pausedAt = now;
      }
    }
    const next = progress(), dt = Math.min(100,now-before);
    if (shown<0 || still.matches || playing) shown = next;
    else shown += (next-shown)*(1-Math.exp(-dt/72));
    if (Math.abs(next-shown)<.0005) shown = next;
    before = now;
    draw(still.matches ? stops[step(shown)] : shown, pausedAt ?? now);
    if (!still.matches && (pausedAt === null || shown !== next)) requestDraw();
  }
  const setup = $(".agent-setup");
  setup.addEventListener("focusin", stop);
  setup.addEventListener("pointerenter", e => {
    if (e.pointerType === "mouse" && (playing || autoplayPending)) stop();
  });
  watchButton.addEventListener("click", () => {
    if (still.matches) return seek(stops[(step(progress())+1)%stops.length]);
    if (playing) return stop();
    play(performance.now());
    requestDraw();
  });
  for (const event of ["wheel","touchstart","keydown","pointerdown"]) {
    window.addEventListener(event, e => {
      if ((playing || autoplayPending) && (!watchButton.contains(e.target) || event === "wheel" || event === "touchstart" && e.touches.length > 1)) stop();
    }, {passive:true});
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && playing) stop();
    else requestDraw();
  });
  const resize = () => { measure(); requestDraw(); };
  root.classList.add("js");
  new ResizeObserver(resize).observe(beats[0]);
  measure();
  document.fonts.ready.then(resize);
  addEventListener("resize",resize);
  still.addEventListener("change",stop);
  addEventListener("scroll",requestDraw,{passive:true});
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) playing = false;
    requestDraw();
  }).observe(story);

  // The three examples play when they come into view, and again the next time.
  const bars = [0.5, 0.7, 0.35, 0.85, 0.6, 1, 0.75];
  function orders(el, on) {
    el.querySelectorAll(".bars i").forEach((b, n) => {
      b.style.transform = on ? `scaleY(${bars[n]})` : "";
      b.style.transitionDelay = on && !still.matches ? `${0.6 + n * 0.09}s` : "0s";
    });
    const out = el.querySelector(".orders b"), start = performance.now() + (still.matches ? -9e3 : 600);
    (function tick() {
      const t = clamp((performance.now() - start) / 1200);
      out.textContent = on && el.classList.contains("play") ? Math.round(ease(t) * 48) : 48;
      if (on && t < 1 && el.classList.contains("play")) requestAnimationFrame(tick);
    })();
  }
  const watch = new IntersectionObserver((seen) => seen.forEach(({ target: el, intersectionRatio: r }) => {
    const on = still.matches || r >= 0.42;
    if ((!on && r > 0.05) || el.classList.contains("play") === on) return;
    el.classList.toggle("play", on);
    if (el.dataset.idea === "shop") orders(el, on);
  }), { threshold: [0, 0.05, 0.42, 0.7] });
  $$(".idea").forEach((el) => watch.observe(el));

  // The last parachute comes down as you reach it.
  const get = $(".get");
  const land = () => {
    const t = still.matches ? 1 : ease(clamp((innerHeight - get.getBoundingClientRect().top) / (innerHeight * 0.95)));
    get.style.setProperty("--fall", `${(t - 1) * 420}px`);
    get.style.setProperty("--sway", `${Math.sin(t * 9) * 9 * (1 - t)}deg`);
  };
  addEventListener("scroll", land, { passive: true });
  land();
})();

// The developer guide is an independent, live SDK example. Its keyboard
// shortcut also works while watching the film. No real recording is needed.
(() => {
  const actions = Parachute.createCommands({target: () => "sample:1"});
  actions.registerAction({
    name: "skip", title: "Preview without pauses", kind: "preview",
    input: {ms: {type: "integer", minimum: 100, maximum: 5000, unit: "ms"}},
    run({ms}) {
      const cuts = [800,1400,2200].filter(gap => gap >= ms);
      const length = 20000 - cuts.reduce((total,gap) => total + gap,0);
      return `Preview · ${(length/1000).toFixed(1)} s · ${cuts.length} ${cuts.length === 1 ? "pause" : "pauses"} skipped · Original unchanged`;
    }
  });
  const root = document.querySelector("#actions");
  Parachute.mountCommands({root, commands: actions});
  root.addEventListener("focusin", () => {
    window.dispatchEvent(new Event("parachute:seek"));
    root.scrollIntoView({block:"center"});
  });
})();
