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
  let preview, session, submitted, command;
  commands.registerAction({
    name: "skip", title: "Preview without pauses", kind: "preview",
    input: { minimum_ms: { type: "integer", minimum: 100, maximum: 5000, unit: "ms" } },
    run({minimum_ms}) {
      const cuts = clips.filter(c => c.kind === "pause" && c.seconds * 1000 >= minimum_ms);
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
    const alias = session.signatures[0].split(" · ")[1].split("(")[0];
    $$(".list .row").forEach((row,i) => { row.textContent = session.signatures[i].split(" · ")[0]; });
    command = alias + "(750)";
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

  // Where the AI goes while it hunts: a spot, what opens there, and what it thinks.
  const hunt = [
    { x: 40, y: 58, on: ".menubar span:nth-child(1)", pop: "file", think: "Not here" },
    { x: 114, y: 58, on: ".menubar span:nth-child(2)", pop: "edit", think: "Nope" },
    { x: 188, y: 58, on: ".menubar span:nth-child(3)", pop: "effects", think: "Maybe? No" },
    { x: 170, y: 350, on: ".tools span:nth-child(2)", pop: "crop", think: "Oops" },
    { x: 280, y: 350, on: ".tools span:nth-child(3)", think: "Hmm" },
    { x: 336, y: 58, on: ".menubar span:nth-child(5)", pop: "help", think: "Still looking" },
  ].map((s) => ({ ...s, el: $(s.on), panel: s.pop && (s.pop === "crop" ? $(".crop") : $(`[data-pop="${s.pop}"]`)) }));
  hunt.forEach((s) => { if (s.panel?.classList.contains("menu")) s.panel.style.left = `${Math.min(s.x - 26, 296)}px`; });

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
  let W, H, distance, hero, normal, small;
  function measure() {
    W = root.clientWidth; H = $(".stage").clientHeight;
    distance = Math.max(1, story.offsetHeight - H);
    small = matchMedia("(max-width:800px) and (orientation:portrait)").matches;
    const center = W * (small ? .5 : .732);
    function fit(first) {
      const top = small ? Math.max(...(first ? [beats[0]] : beats.slice(1)).map(b => b.offsetTop + b.offsetHeight)) + 12 : 58;
      const bottom = H - (small || H < 600 ? 60 : 78);
      const above = first ? 306 : 110;
      const scale = Math.max(.1, Math.min((bottom - top) / (462 + above), (small ? W - 40 : W * .44) / 460, 1.65));
      return {scale, x:center - scale * 230, y:(top + bottom + (above - 450) * scale) / 2};
    }
    hero = fit(true); normal = fit(false);
  }
  const place = (el, x, y, rest = "") => { el.style.transform = `translate(${x}px, ${y}px) ${rest}`; };
  const show = (el, o) => { el.style.opacity = o; };
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const step = p => starts.findLastIndex(s => p >= s);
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
    const storm = ease(part(p,.24,.28)) * (1 - ease(part(p,.49,.53)));
    show($(".storm"), storm);
    story.classList.toggle("dark", active === 2);
    for (const c of clouds) {
      place(c.el, c.x * W + Math.sin(t * 0.24 + c.w) * 45, (0.4 + (c.at - p) * c.speed * 2) * H);
      show(c.el, mix(0.8, 0.15, storm));
    }

    // Keep the canopy inside the illustration even at short mobile heights.
    const away = ease(part(p, .12, .17));
    const scale = mix(hero.scale, normal.scale, away);
    const dx = (1-away) * Math.sin(t*.72) * 8;
    place(scene,mix(hero.x,normal.x,away)+dx,mix(hero.y,normal.y,away)+(1-away)*breeze*5,`scale(${scale})`);
    const drop = ease(part(p,.51,.61)), leave = ease(part(p,.645,.69));
    if (p < .4) {
      place(chute,0,-322 - away*60,`rotate(${breeze*2.5}deg)`);
      show(chute,1-away);
    } else {
      place(chute,0, mix(-118,-14,drop) - 70*leave, `scale(.81) rotate(${breeze*2}deg)`);
      show(chute,part(p,.51,.535)*(1-leave));
    }
    const dismiss = ease(part(p,.832,.86));
    place(list,0,mix(-104,0,drop)+dismiss*18);
    show(list,part(p,.51,.535)*(1-dismiss));
    show($(".ask"), part(p,.164,.18)*(1-part(p,.24,.26)));
    setText($(".words"),ASK.slice(0,Math.round(part(p,.17,.206)*ASK.length)));
    const q = part(p,.26,.48)*hunt.length, i = Math.min(hunt.length-1,Math.floor(q)), f = q-i;
    const from = i ? hunt[i-1] : {x:360,y:290}, at = hunt[i];
    let x = mix(from.x,at.x,ease(clamp(f/.42))), y = mix(from.y,at.y,ease(clamp(f/.42)));
    const hunting = active === 2;
    hunt.forEach((s,n) => {
      const open = hunting && n === i && f > .46;
      s.el.classList.toggle("on",open);
      if (s.panel) show(s.panel,open ? 1 : 0);
    });
    const clicks = i + (f>.46 ? 1 : 0);
    setText($(".clicks b"), String(clicks));
    setText($(".clicks").lastChild, clicks===1 ? " click" : " clicks");
    show($(".clicks"), hunting && clicks ? 1 : 0);
    if (p >= .51) {
      const go = ease(part(p,.51,.625));
      x = mix(at.x,318,go); y = mix(at.y,293,go);
    }
    setText($(".think"), hunting && f>.6 ? at.think : p>.63 && p<.68 ? "Found it!" : "");
    $(".row.first").classList.toggle("on",p>.626);
    place(agent,x,y);
    agent.firstElementChild.style.transform = `scale(${hunting && f>.42 && f<.54 ? .78 : 1})`;
    agent.classList.toggle("flip", x>223);
    agent.classList.toggle("offer",active === 3);
    show(agent, part(p,.26,.273)*(1-part(p,.677,.69)));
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
    place($(".playhead"), (still.matches ? .51 : (t%6)/6)*total*20, 0);
    const receipt = pop(part(p,.89,.925));
    show($(".receipt"),clamp(receipt));
    place($(".receipt"),0,(1-receipt)*40);
    $(".tools").style.visibility = p>.515 ? "hidden" : "visible";
    $(".legend").style.visibility = p>.515 && p<.86 ? "hidden" : "visible";
    setText($(".watch b"),still.matches ? active===5 ? "Restart" : "Next" : playing ? "Pause" : p>.97 ? "Replay" : p>.02 ? "Play" : "Play demo");
    setText($(".watch span"),playing ? "Ⅱ" : "▶");
  }

  // Start once at the top. Preserve deep links, restored scroll and manual input.
  let autoplayPending = !still.matches && (!location.hash || location.hash === "#start");
  let pausedAt = null;
  let playing = false, started, visible = false, frameID, shown = -1, before = 0;
  const progress = () => clamp(-story.getBoundingClientRect().top / distance);
  const seek = p => window.scrollTo(0, Math.round(p*distance));
  const duration = 18500;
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
      if (!still.matches && progress() === 0) play(now);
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
