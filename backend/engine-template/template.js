/* DukaanStudio Master Template loader (task 4.1). Scenes + GSAP timeline (task 4.2). */
(function () {
  "use strict";

  var DIMENSIONS = {
    "9:16": { cls: "ratio-9-16", width: 720, height: 1280 },
    "1:1": { cls: "ratio-1-1", width: 720, height: 720 },
    "16:9": { cls: "ratio-16-9", width: 1280, height: 720 },
  };
  var RATIO_CLASSES = ["ratio-9-16", "ratio-1-1", "ratio-16-9"];

  function applyConfig(config) {
    var root = document.documentElement;
    if (config.primaryColor) root.style.setProperty("--brand-primary", config.primaryColor);
    if (config.accentColor) root.style.setProperty("--brand-accent", config.accentColor);

    var dim = DIMENSIONS[config.aspectRatio] || DIMENSIONS["9:16"];
    RATIO_CLASSES.forEach(function (c) { document.body.classList.remove(c); });
    document.body.classList.add(dim.cls);

    var stage = document.getElementById("stage");
    stage.setAttribute("data-width", String(dim.width));
    stage.setAttribute("data-height", String(dim.height));
    var total = config.timeline && config.timeline.totalDuration;
    if (total) stage.setAttribute("data-duration", String(total));

    // Safe zone: scenes 4 and 5 carry .safe-zone-bottom in index.html; styles.css gates it to .ratio-9-16.

    return dim;
  }

  var SCENE_NAMES = ["hook", "feature", "lifestyle", "price", "outro"];
  var SCENE_ALIASES = { hook: 0, features: 1, feature: 1, lifestyle: 2, price: 3, outro: 4 };
  var PCTS = [[0, 0.17], [0.17, 0.4], [0.4, 0.63], [0.63, 0.83], [0.83, 1]];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function fmtPrice(n) {
    var v = Math.round(Number(n) || 0);
    return "Rs. " + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function words(s) {
    return String(s || "").split(/\s+/).filter(Boolean);
  }

  function isAsset(p) {
    return typeof p === "string" && p.length > 0 && !/\/none$/i.test(p) && p.indexOf("..") === -1;
  }

  function imageEl(src, cls) {
    var img = el("img", cls);
    if (isAsset(src)) {
      img.src = src;
      img.onerror = function () { img.style.visibility = "hidden"; };
    } else {
      img.style.visibility = "hidden";
    }
    img.alt = "";
    return img;
  }

  function brandBadge(config, cls) {
    if (isAsset(config.logoPath)) {
      var img = imageEl(config.logoPath, "logo-img " + cls);
      return img;
    }
    return el("div", "logo-badge " + cls, config.brandName || "");
  }

  // Scene windows: prefer config.timeline.scenes, fall back to percentage bands.
  function sceneWindows(config) {
    var total = Number(config.timeline && config.timeline.totalDuration) || 30;
    var out = [];
    var list = (config.timeline && config.timeline.scenes) || [];
    for (var i = 0; i < 5; i++) {
      var s = null;
      for (var j = 0; j < list.length; j++) {
        var k = SCENE_ALIASES[String(list[j].name || "").toLowerCase()];
        if (k === i) { s = list[j]; break; }
      }
      if (!s && list[i]) s = list[i];
      var start = s && isFinite(s.startSec) ? Number(s.startSec) : PCTS[i][0] * total;
      var end = s && isFinite(s.endSec) ? Number(s.endSec) : PCTS[i][1] * total;
      if (end <= start) end = start + 0.1;
      out.push({ start: start, end: end, dur: end - start });
    }
    return { total: total, scenes: out };
  }

  function renderScenes(config, dim, stage) {
    var copy = config.scenes || {};
    var imgs = Array.isArray(config.studioImages) ? config.studioImages : [];
    var win = sceneWindows(config);
    var total = win.total;
    var S = SCENE_NAMES.map(function (n, i) {
      return stage.querySelector('[data-scene="' + (i + 1) + '"]');
    });

    // Clip timing attributes
    S.forEach(function (sec, i) {
      sec.setAttribute("data-start", String(win.scenes[i].start));
      sec.setAttribute("data-duration", String(win.scenes[i].dur));
      sec.setAttribute("data-track-index", String(i + 1));
      sec.innerHTML = "";
    });

    var tl = gsap.timeline({ paused: true });

    // ---- Scene 1: Hook ----
    var w1 = win.scenes[0], s1 = S[0];
    var bg1 = imageEl(imgs[0], "bg-img");
    var shade1 = el("div", "shade");
    var badge1 = brandBadge(config, "top-left-badge");
    var hl = el("h1", "hook-headline");
    var hookWords = words(copy.hook_headline).map(function (w) {
      var sp = el("span", "kw", w);
      hl.appendChild(sp);
      hl.appendChild(document.createTextNode(" "));
      return sp;
    });
    s1.appendChild(bg1); s1.appendChild(shade1); s1.appendChild(badge1); s1.appendChild(hl);
    tl.fromTo(bg1, { scale: 1 }, { scale: 1.18, duration: w1.dur, ease: "none" }, w1.start);
    tl.fromTo(badge1, { opacity: 0, y: -20 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, w1.start + 0.2);
    hookWords.forEach(function (sp, i) {
      tl.fromTo(sp, { opacity: 0, y: 40, scale: 0.8 }, { opacity: 1, y: 0, scale: 1, duration: 0.4, ease: "back.out(1.7)" }, w1.start + 0.5 + i * 0.28);
    });

    // ---- Scene 2: Feature Spotlight ----
    var w2 = win.scenes[1], s2 = S[1];
    var bg2 = imageEl(imgs[1], "bg-img pan");
    var shade2 = el("div", "shade");
    var pillWrap = el("div", "pills");
    var pills = (Array.isArray(copy.feature_pills) ? copy.feature_pills : []).slice(0, 3).map(function (t) {
      var p = el("div", "pill", t);
      pillWrap.appendChild(p);
      return p;
    });
    s2.appendChild(bg2); s2.appendChild(shade2); s2.appendChild(pillWrap);
    tl.fromTo(bg2, { x: -50, scale: 1.2 }, { x: 50, scale: 1.2, duration: w2.dur, ease: "none" }, w2.start);
    pills.forEach(function (p, i) {
      tl.fromTo(p, { opacity: 0, x: -80 }, { opacity: 1, x: 0, duration: 0.5, ease: "power3.out" }, w2.start + 0.4 + i * 0.5);
    });

    // ---- Scene 3: Lifestyle / Vibe ----
    var w3 = win.scenes[2], s3 = S[2];
    var bg3 = imageEl(imgs[2], "bg-img");
    var shade3 = el("div", "shade");
    var bh = el("h2", "benefit-headline", copy.benefit_headline || "");
    var flash = el("div", "flash");
    s3.appendChild(bg3); s3.appendChild(shade3); s3.appendChild(bh); s3.appendChild(flash);
    tl.fromTo(bg3, { opacity: 0, scale: 1.05 }, { opacity: 1, scale: 1.12, duration: Math.min(0.6, w3.dur / 3), ease: "power1.out" }, w3.start);
    tl.fromTo(bg3, { scale: 1.12 }, { scale: 1.2, duration: Math.max(0.1, w3.dur - 0.6), ease: "none" }, w3.start + 0.6);
    tl.fromTo(flash, { opacity: 0.9 }, { opacity: 0, duration: 0.45, ease: "power2.out" }, w3.start);
    tl.fromTo(bh, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, w3.start + 0.5);

    // ---- Scene 4: Price & Trust ----
    var w4 = win.scenes[3], s4 = S[3];
    var col4 = el("div", "content-col");
    var card = el("div", "price-card");
    var shot = imageEl(imgs[0], "card-shot");
    var priceEl = el("div", "price-value", fmtPrice(config.pricePkr));
    card.appendChild(shot); card.appendChild(priceEl);
    var cod = null;
    if (config.freeCod === true) {
      cod = el("div", "cod-badge", "Cash on Delivery Available");
      card.appendChild(cod);
    }
    col4.appendChild(card);
    s4.appendChild(col4);
    tl.fromTo(card, { opacity: 0, y: 60, scale: 0.92 }, { opacity: 1, y: 0, scale: 1, duration: 0.6, ease: "power3.out" }, w4.start + 0.1);
    tl.fromTo(priceEl, { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.5, ease: "back.out(1.7)" }, w4.start + 0.5);
    if (cod) tl.fromTo(cod, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, w4.start + 1.0);

    // ---- Scene 5: Brand Outro ----
    var w5 = win.scenes[4], s5 = S[4];
    var col5 = el("div", "content-col outro-col");
    var logo5 = brandBadge(config, "outro-logo");
    var name5 = el("h2", "outro-brand", config.brandName || "");
    var cta5 = el("div", "outro-cta", copy.cta_line || "");
    col5.appendChild(logo5); col5.appendChild(name5); col5.appendChild(cta5);
    s5.appendChild(col5);
    tl.fromTo(logo5, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.6, ease: "back.out(1.7)" }, w5.start + 0.1);
    tl.fromTo(name5, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, w5.start + 0.5);
    tl.fromTo(cta5, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, w5.start + 0.9);

    // Pin timeline length to totalDuration (no-op anchor at the end)
    tl.set(stage, { opacity: 1 }, total);

    window.__timelines = window.__timelines || {};
    window.__timelines["root"] = tl;

    // Audio (HyperFrames timed audio element)
    var old = stage.querySelector("audio");
    if (old) old.remove();
    if (isAsset(config.audio)) {
      var a = document.createElement("audio");
      a.id = "voiceover";
      a.src = config.audio;
      a.setAttribute("data-start", "0");
      a.setAttribute("data-duration", String(total));
      a.setAttribute("data-track-index", "0");
      a.setAttribute("data-volume", "1");
      a.preload = "auto";
      stage.appendChild(a);
    }
  }
  window.__dukaanTemplate = { ready: null, config: null, renderScenes: renderScenes };

  window.__dukaanTemplate.ready = fetch("./config.json")
    .then(function (r) {
      if (!r.ok) throw new Error("config.json HTTP " + r.status);
      return r.json();
    })
    .then(function (config) {
      var dim = applyConfig(config);
      window.__dukaanTemplate.config = config;
      renderScenes(config, dim, document.getElementById("stage"));
      document.body.setAttribute("data-ready", "true");
      return config;
    })
    .catch(function (err) {
      console.error("[template] failed to load config:", err);
      document.body.setAttribute("data-ready", "error");
    });
})();
