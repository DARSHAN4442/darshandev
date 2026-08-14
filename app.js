/* ==========================================================================
   Darshan Anghan — portfolio runtime
   Vanilla JS, no dependencies. Sections:
     1. helpers
     2. boot sequence
     3. WebGL hero (SDF-raymarched iPhone)
     4. App Store showcase (live fetch + icon colour extraction + filtering)
     5. scroll reveal, counters, nav state
     6. command palette
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------------------------------------------------------- 1. utils */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var el = function (tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  $('#year').textContent = String(new Date().getFullYear());

  /* ------------------------------------------------------- 1a. diagnostics */
  /* Load the page with #debug to get an on-screen readout. There is no way to
     see a phone's console from here, so this is how a device reports back. */
  var DEBUG = window.location.hash === '#debug';
  var dbgEvents = [];
  var dbgError = '';

  window.addEventListener('error', function (e) {
    dbgError = (e.message || 'error') + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno;
    dbgRender();
  });

  function dbgRender() {
    if (!DEBUG) return;
    var box = $('#dbg');
    if (!box) {
      box = el('div');
      box.id = 'dbg';
      box.setAttribute('style', 'position:fixed;left:6px;right:6px;bottom:6px;z-index:999;'
        + 'padding:9px 11px;border:1px solid #ff5b2e;border-radius:8px;'
        + 'background:rgba(5,6,10,.94);color:#e7eaf0;font:400 10px/1.5 monospace;'
        + 'white-space:pre-wrap;max-height:44vh;overflow:auto');
      document.body.appendChild(box);
    }
    var open = $('#appsGrid .app.is-showing');
    var strip = open && open.querySelector('.scr__strip');
    box.textContent = [
      'vw=' + window.innerWidth + ' dpr=' + (window.devicePixelRatio || 1),
      'hover:none=' + window.matchMedia('(hover: none)').matches
        + '  pointer:coarse=' + window.matchMedia('(pointer: coarse)').matches,
      'cards=' + $$('#appsGrid .app').length
        + ' hasShots=' + $$('#appsGrid .app.has-shots').length
        + ' hints=' + $$('.phone__hint').length
        + ' bound=' + $$('#appsGrid .app[data-tap-bound]').length,
      'open=' + (open ? open.dataset.id : 'none')
        + (strip ? ' framesPainted=' + $$('.scr__frame', strip).filter(function (f) {
          return f.style.backgroundImage;
        }).length + '/' + strip.children.length
          + ' framePx=' + Math.round(strip.children[0].getBoundingClientRect().width)
          + ' shotOpacity=' + getComputedStyle(open.querySelector('.scr__shot')).opacity
          : ''),
      'events: ' + (dbgEvents.join(' ') || '(none yet — tap a device)'),
      dbgError ? 'ERROR: ' + dbgError : 'no js errors'
    ].join('\n');
  }

  function dbgTap(label) {
    dbgEvents.push(label);
    if (dbgEvents.length > 5) dbgEvents.shift();
    dbgRender();
  }

  /* ------------------------------------------------- 1b. experience clock */
  /* Single source of truth for "how long has Darshan been doing this".
     Everything on the page that quotes a duration derives from this date, so
     the site ages itself instead of needing an edit every few months. */
  var CAREER_START = '2024-01-01';

  /* Whole months between the start date and today, calendar-accurate (no
     365.25-day fudging, which drifts and can read "11 mos" on an anniversary). */
  function monthsOfExperience(startISO) {
    var parts = startISO.split('-');
    var start = new Date(+parts[0], +parts[1] - 1, +parts[2]);
    var now = new Date();
    var months = (now.getFullYear() - start.getFullYear()) * 12
      + (now.getMonth() - start.getMonth());
    // Not a full month yet if we haven't reached the same day-of-month.
    if (now.getDate() < start.getDate()) months -= 1;
    return Math.max(0, months);
  }

  function initExperience() {
    var months = monthsOfExperience(CAREER_START);
    var years = months / 12;
    var whole = Math.floor(months / 12);
    var rem = months % 12;

    // "2 yrs 6 mos" — drops the months on an exact anniversary, and the years
    // entirely below the first one (never "0 yrs 5 mos").
    var ym = '';
    if (whole) ym = whole + (whole === 1 ? ' yr' : ' yrs');
    if (rem || !whole) {
      ym += (ym ? ' ' : '') + rem + (rem === 1 ? ' mo' : ' mos');
    }

    // "2.5" — one decimal, trailing ".0" trimmed so it reads "3" not "3.0".
    var dec = (Math.floor(years * 10) / 10).toFixed(1).replace(/\.0$/, '');

    $$('[data-exp]').forEach(function (node) {
      var kind = node.getAttribute('data-exp');
      if (kind === 'ym') {
        node.textContent = ym;
      } else if (kind === 'dec') {
        node.textContent = dec;
      } else if (kind === 'count') {
        // Feeds the animated stat tile; initCounters reads data-count.
        node.setAttribute('data-count', dec);
        if (dec.indexOf('.') === -1) node.setAttribute('data-decimals', '0');
      }
    });
  }

  /* ---------------------------------------------------------- 2. boot screen */
  var BOOT_LINES = [
    '$ xcodebuild -scheme Portfolio -configuration Release',
    '▸ Compiling <b>Darshan.swift</b>',
    '▸ Linking UIKit · SwiftUI · ARKit · Firebase',
    '▸ Fetching App Store listings <i>…</i>',
    '▸ <b>BUILD SUCCEEDED</b> <i>— 14 apps indexed</i>',
    '$ open Portfolio.app<span class="cursor"></span>'
  ];

  function finishBoot() {
    var boot = $('#boot');
    if (!boot || boot.classList.contains('is-done')) return;
    boot.classList.add('is-done');
    document.body.classList.remove('is-booting');
    document.body.classList.add('is-ready');
    window.setTimeout(function () { boot.remove(); }, 700);
  }

  function runBoot() {
    // Skip the animation for repeat visits, reduced-motion users, or deep links.
    var seen = false;
    try { seen = window.sessionStorage.getItem('booted') === '1'; } catch (e) { /* private mode */ }
    if (reduceMotion || seen || window.location.hash) {
      finishBoot();
      return;
    }
    try { window.sessionStorage.setItem('booted', '1'); } catch (e) { /* ignore */ }

    var log = $('#bootLog');
    var bar = $('#bootBar');
    var i = 0;

    // Any interaction skips ahead — never trap someone behind a preloader.
    var skip = function () { finishBoot(); };
    document.addEventListener('click', skip, { once: true });
    document.addEventListener('keydown', skip, { once: true });

    (function step() {
      if (i >= BOOT_LINES.length) {
        window.setTimeout(finishBoot, 260);
        return;
      }
      var line = el('span', 'boot__line');
      line.innerHTML = BOOT_LINES[i];
      log.appendChild(line);
      i += 1;
      bar.style.width = (i / BOOT_LINES.length) * 100 + '%';
      window.setTimeout(step, i === 1 ? 210 : 165);
    })();
  }

  /* ----------------------------------------------------------- 3. WebGL hero */
  var VERT = [
    'attribute vec2 aPos;',
    'void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }'
  ].join('\n');

  var FRAG = [
    'precision highp float;',
    'uniform vec2  uRes;',
    'uniform float uTime;',
    'uniform vec2  uMouse;',

    'const vec3 ACC = vec3(1.000, 0.357, 0.180);',   /* Swift orange */
    'const vec3 GRN = vec3(0.310, 0.941, 0.647);',   /* terminal green */
    'const vec3 BG  = vec3(0.019, 0.023, 0.039);',
    'const vec3 PB  = vec3(0.600, 1.235, 0.058);',   /* phone half-extents */
    'const float PR = 0.105;',                       /* corner radius */

    /* world -> local rotation, and the phone origin */
    'mat3 R;',
    'vec3 T;',

    'mat3 rotY(float a){ float c=cos(a), s=sin(a);',
    '  return mat3(c,0.0,-s, 0.0,1.0,0.0, s,0.0,c); }',
    'mat3 rotX(float a){ float c=cos(a), s=sin(a);',
    '  return mat3(1.0,0.0,0.0, 0.0,c,-s, 0.0,s,c); }',

    'float hash(float n){ return fract(sin(n * 127.1) * 43758.5453123); }',

    'float sdRoundBox(vec3 p, vec3 b, float r){',
    '  vec3 q = abs(p) - b + r;',
    '  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;',
    '}',

    'float scene(vec3 p){ return sdRoundBox(R * (p - T), PB, PR); }',

    'vec3 normalAt(vec3 p){',
    '  vec2 e = vec2(0.0016, 0.0);',
    '  return normalize(vec3(',
    '    scene(p + e.xyy) - scene(p - e.xyy),',
    '    scene(p + e.yxy) - scene(p - e.yxy),',
    '    scene(p + e.yyx) - scene(p - e.yyx)));',
    '}',

    /* Code-on-screen: rows of syntax-coloured bars scrolling upward. */
    'vec3 screenPix(vec2 uv, float t){',
    '  float rows = 21.0;',
    '  float sy = uv.y * rows - t * 1.1;',
    '  float row = floor(sy);',
    '  float fy = fract(sy);',
    '  float indent = floor(hash(row) * 3.0) * 0.085;',
    '  float w = 0.14 + hash(row + 11.3) * 0.54;',
    '  float bar = step(indent, uv.x) * step(uv.x, indent + w);',
    '  bar *= smoothstep(0.62, 0.44, fy) * smoothstep(0.02, 0.17, fy);',
    '  vec3 c = mix(ACC, GRN, hash(row + 5.7)) * bar * 1.35;',
    '  c += ACC * 0.075;',
    '  c += GRN * 0.10 * smoothstep(0.90, 1.0, uv.y);',
    '  return c;',
    '}',

    /* Brushed-titanium frame. */
    'vec3 framePix(vec3 n, vec3 v){',
    '  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.2);',
    '  float k = max(dot(n, normalize(vec3(-0.55, 0.75, 0.45))), 0.0);',
    '  float f = max(dot(n, normalize(vec3( 0.75, -0.25, 0.40))), 0.0);',
    '  vec3 c = vec3(0.05) + ACC * pow(k, 1.6) * 0.70 + GRN * pow(f, 2.0) * 0.22;',
    '  c += vec3(0.90, 0.95, 1.00) * fres * 0.40;',
    '  return c;',
    '}',

    'void main(){',
    '  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;',
    '  float t = uTime;',
    '  float asp = uRes.x / uRes.y;',
    /* Wide screens: device sits right of the hero copy. Narrow screens: drop it
       low so the stacked copy and terminal readout stay clear of it. */
    '  bool wide = asp > 1.15;',
    '  float offX = wide ? asp * 0.26 : 0.0;',
    '  float offY = wide ? 0.02 : -0.26;',

    /* Camera pulled back so the phone fills ~two thirds of the hero height
       rather than overflowing it. */
    '  vec3 ro = vec3(0.0, 0.0, 8.6);',
    '  vec3 rd = normalize(vec3(uv.x - offX, uv.y - offY, -2.35));',

    '  float yaw   =  0.55 + sin(t * 0.24) * 0.20 - uMouse.x * 0.42;',
    '  float pitch = -0.10 + sin(t * 0.31) * 0.07 + uMouse.y * 0.26;',
    '  R = rotX(pitch) * rotY(yaw);',
    '  T = vec3(0.0, sin(t * 0.5) * 0.055, 0.0);',

    '  float d = 0.02;',
    '  float dist = 0.0;',
    '  float glow = 0.0;',
    '  bool hit = false;',
    '  for(int i = 0; i < 96; i++){',
    '    vec3 p = ro + rd * d;',
    '    dist = scene(p);',
    '    glow += 0.0055 / (0.05 + dist * dist * 6.0);',
    '    if(dist < 0.0018){ hit = true; break; }',
    '    d += dist * 0.92;',
    '    if(d > 26.0) break;',
    '  }',

    /* Background wash */
    '  vec3 col = BG + vec3(0.011, 0.013, 0.020) * (1.0 - uv.y);',
    '  float rr = length(vec2(uv.x - offX, (uv.y - offY) * 0.78));',
    '  col += ACC * 0.055 * exp(-rr * 2.4);',

    /* Perspective floor grid */
    '  if(rd.y < -0.0015){',
    '    float tp = (-2.55 - ro.y) / rd.y;',
    '    if(tp > 0.0 && (!hit || tp < d)){',
    '      vec3 fp = ro + rd * tp;',
    '      float dd = length(fp.xz - ro.xz);',
    '      vec2 g = abs(fract(fp.xz * 0.38) - 0.5);',
    '      float lw = 26.0 / (1.0 + dd * 0.10);',
    '      float line = 1.0 - clamp(min(g.x, g.y) * lw, 0.0, 1.0);',
    '      float fade = exp(-max(dd - 3.0, 0.0) * 0.14);',
    '      col += mix(ACC, GRN, 0.35) * line * 0.42 * fade;',
    '      col += ACC * 0.035 * fade;',
    /* cheap fake reflection pooled under the device */
    '      col += ACC * 0.12 * exp(-abs(fp.x - offX * 3.66) * 0.8) * fade;',
    '    }',
    '  }',

    /* Surface shading */
    '  if(hit){',
    '    vec3 p  = ro + rd * d;',
    '    vec3 nL = R * normalAt(p);',
    '    vec3 vL = R * (-rd);',
    '    vec3 qL = R * (p - T);',
    '    vec3 c;',
    '    if(nL.z > 0.86 && abs(qL.x) < 0.548 && abs(qL.y) < 1.183){',
    '      vec2 suv = vec2((qL.x + 0.548) / 1.096, (qL.y + 1.183) / 2.366);',
    '      c = screenPix(suv, t);',
    '      float e = smoothstep(0.0, 0.030,',
    '        min(min(suv.x, 1.0 - suv.x), min(suv.y, 1.0 - suv.y)));',
    '      c = mix(vec3(0.006), c, e);',
    '    } else {',
    '      c = framePix(nL, vL);',
    '    }',
    '    col = c + mix(ACC, GRN, 0.40) *',
    '      pow(1.0 - clamp(dot(nL, vL), 0.0, 1.0), 4.0) * 0.45;',
    '  }',

    '  col += mix(ACC, GRN, 0.25) * glow * 0.10;',

    /* Vignette, tonemap, dither */
    '  col *= 1.0 - 0.30 * dot(uv, uv);',
    '  col = col / (1.0 + col * 0.55);',
    '  col = pow(max(col, 0.0), vec3(0.85));',
    '  col += (hash(gl_FragCoord.x + gl_FragCoord.y * 137.0) - 0.5) / 255.0;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('[hero] shader compile failed:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function initHero() {
    var canvas = $('#gl');
    if (!canvas) return;

    var gl = null;
    try {
      gl = canvas.getContext('webgl', { antialias: false, alpha: false,
        powerPreference: 'low-power', depth: false, stencil: false })
        || canvas.getContext('experimental-webgl');
    } catch (e) { gl = null; }

    if (!gl) {
      canvas.classList.add('is-fallback');
      return;
    }

    var vs = compile(gl, gl.VERTEX_SHADER, VERT);
    var fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) {
      canvas.classList.add('is-fallback');
      return;
    }

    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[hero] link failed:', gl.getProgramInfoLog(prog));
      canvas.classList.add('is-fallback');
      return;
    }
    gl.useProgram(prog);

    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    var uRes = gl.getUniformLocation(prog, 'uRes');
    var uTime = gl.getUniformLocation(prog, 'uTime');
    var uMouse = gl.getUniformLocation(prog, 'uMouse');

    var mouse = { x: 0, y: 0 };
    var target = { x: 0, y: 0 };
    var dpr = 1;

    function resize() {
      // Cap DPR — a full-screen raymarcher at 3x is wasted work.
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      var w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      var h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
    }

    function draw(time) {
      gl.uniform1f(uTime, time);
      mouse.x += (target.x - mouse.x) * 0.06;
      mouse.y += (target.y - mouse.y) * 0.06;
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    resize();

    if (reduceMotion) {
      draw(0);                       // one static frame, no loop
      window.addEventListener('resize', function () { resize(); draw(0); });
      return;
    }

    var visible = true;
    var running = false;
    var raf = 0;
    var start = performance.now();

    function loop(now) {
      draw((now - start) / 1000);
      raf = window.requestAnimationFrame(loop);
    }
    function play() {
      if (running || !visible || document.hidden) return;
      running = true;
      raf = window.requestAnimationFrame(loop);
    }
    function pause() {
      running = false;
      window.cancelAnimationFrame(raf);
    }

    // Don't burn GPU on a hero nobody is looking at.
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible) { play(); } else { pause(); }
      }, { threshold: 0.01 }).observe(canvas);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { pause(); } else { play(); }
    });

    window.addEventListener('resize', function () { resize(); }, { passive: true });

    window.addEventListener('pointermove', function (e) {
      target.x = (e.clientX / window.innerWidth) * 2 - 1;
      target.y = (e.clientY / window.innerHeight) * 2 - 1;
    }, { passive: true });

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      pause();
      canvas.classList.add('is-fallback');
    });

    play();
  }

  /* ------------------------------------------------- 4. App Store showcase */
  var IDS = (window.APP_SNAPSHOT || []).map(function (a) { return a.id; });
  var cards = Object.create(null);   // id -> { node refs }

  /* Average an icon down to one saturated accent colour, used for the card's
     hover glow. Apple's CDN sends `access-control-allow-origin: *`, so the
     canvas stays untainted and getImageData works. */
  function tintFromIcon(url) {
    return new Promise(function (resolve) {
      if (!url) { resolve(null); return; }
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          var n = 16;
          var c = document.createElement('canvas');
          c.width = n; c.height = n;
          var ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, n, n);
          var px = ctx.getImageData(0, 0, n, n).data;
          var r = 0, g = 0, b = 0, wsum = 0;
          for (var i = 0; i < px.length; i += 4) {
            var mx = Math.max(px[i], px[i + 1], px[i + 2]);
            var mn = Math.min(px[i], px[i + 1], px[i + 2]);
            // Weight vivid pixels so a white background doesn't win.
            var w = (mx - mn) / 255 + 0.08;
            r += px[i] * w; g += px[i + 1] * w; b += px[i + 2] * w;
            wsum += w;
          }
          if (!wsum) { resolve(null); return; }
          r /= wsum; g /= wsum; b /= wsum;
          // Push toward a usable glow: boost saturation, floor the lightness.
          var mean = (r + g + b) / 3;
          var boost = 1.55;
          r = Math.min(255, mean + (r - mean) * boost);
          g = Math.min(255, mean + (g - mean) * boost);
          b = Math.min(255, mean + (b - mean) * boost);
          var lift = Math.max(1, 150 / Math.max(1, (r + g + b) / 3));
          resolve('rgb(' + [r, g, b].map(function (v) {
            return Math.round(Math.min(255, v * lift));
          }).join(',') + ')');
        } catch (e) {
          resolve(null);          // tainted canvas or blocked image
        }
      };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
  }

  function buildCard(app) {
    var card = el('div', 'app rise');
    card.dataset.framework = app.framework;
    card.dataset.id = app.id;

    /* --- device ------------------------------------------------------- */
    var phone = el('div', 'phone');
    var screen = el('div', 'phone__screen');

    var scr = el('div', 'scr');
    var wall = el('div', 'scr__wall');
    var icon = el('div', 'scr__icon');
    var name = el('p', 'scr__name');
    var genre = el('p', 'scr__genre');
    scr.appendChild(wall);
    scr.appendChild(el('div', 'scr__tint'));
    scr.appendChild(icon);
    scr.appendChild(name);
    scr.appendChild(genre);

    var shot = el('div', 'scr__shot');
    var strip = el('div', 'scr__strip');
    shot.appendChild(strip);

    /* Fake status bar + home indicator sit above the screen content. */
    var status = el('div', 'scr__status');
    status.appendChild(el('span', null, '9:41'));
    var right = el('span', 'scr__bars');
    right.appendChild(el('i'));
    right.appendChild(el('i'));
    right.appendChild(el('i'));
    var batt = el('span', 'scr__batt');
    batt.appendChild(el('span'));
    right.appendChild(batt);
    status.appendChild(right);

    screen.appendChild(scr);
    screen.appendChild(shot);
    screen.appendChild(status);
    screen.appendChild(el('div', 'scr__home'));
    screen.appendChild(el('div', 'phone__island'));
    screen.appendChild(el('div', 'phone__glare'));
    phone.appendChild(screen);
    phone.appendChild(el('span', 'phone__badge', app.framework));
    card.appendChild(phone);

    /* --- caption ------------------------------------------------------ */
    var body = el('div', 'app__body');
    var title = el('h3', 'app__title');
    var blurb = el('p', 'app__blurb', app.blurb);
    var foot = el('p', 'app__foot');
    body.appendChild(title);
    body.appendChild(blurb);
    body.appendChild(foot);
    card.appendChild(body);

    cards[app.id] = {
      card: card, wall: wall, icon: icon, name: name, genre: genre,
      shot: shot, strip: strip, title: title, foot: foot,
      shots: [], primed: false
    };

    /* Screenshots load on first reveal, not on page load — eagerly priming a
       frame for every card would pull several hundred KB nobody has looked at.
       Each image is decoded before it's painted, so the strip never shows a
       half-drawn frame. */
    function prime() {
      var ref = cards[app.id];
      if (ref.primed || !ref.shots.length) return;
      ref.primed = true;
      ref.shots.forEach(function (src, i) {
        var img = new Image();
        img.onload = function () {
          // One source fills two frames — the strip is the set, doubled.
          Array.prototype.forEach.call(ref.strip.children, function (frame) {
            if (frame.getAttribute('data-src') === src) {
              frame.style.backgroundImage = 'url("' + src + '")';
            }
          });
          // Backstop: paint the first shot on the clipping layer too, so a
          // browser that mis-sizes the flex track still shows a screenshot
          // instead of a black rectangle.
          if (i === 0) {
            ref.shot.style.backgroundImage = 'url("' + src + '")';
            ref.shot.style.backgroundSize = 'cover';
            ref.shot.style.backgroundPosition = 'center top';
            /* Only now is there anything worth showing. Until this lands the
               icon stays put, so a tap on a slow connection never uncovers a
               black rectangle for the seconds the images take to arrive. */
            ref.card.classList.add('shots-ready');
            var h = ref.card.querySelector('.phone__hint');
            if (h) h.textContent = 'tap to preview';
            dbgRender();
          }
        };
        img.src = src;
      });
    }

    cards[app.id].prime = prime;
    card.addEventListener('pointerenter', prime);
    card.addEventListener('focusin', prime);   // keyboard parity

    return card;
  }

  /* Lay out the scrolling filmstrip: the screenshot set listed twice, so the
     -50% keyframe lands on a frame identical to the start and the loop is
     seamless. Pace it by count so a 5-shot app doesn't race a 2-shot one. */
  function buildStrip(ref) {
    /* refreshLive re-paints every card, but the screenshot list is usually
       identical to the baked one. Rebuilding then would discard frames that
       have already been primed and leave the strip permanently blank, since
       the images' onload callbacks have long since fired against the old
       nodes. Only rebuild when the list actually changed. */
    var key = ref.shots.join('|');
    if (ref.stripKey === key) return;
    ref.stripKey = key;

    ref.strip.textContent = '';
    ref.primed = false;
    ref.card.classList.remove('shots-ready');
    if (!ref.shots.length) return;

    var frames = ref.shots.concat(ref.shots);
    ref.strip.style.setProperty('--n', String(frames.length));
    ref.strip.style.setProperty('--dur', (ref.shots.length * 2.6).toFixed(1) + 's');

    /* Size the track with plain percentages rather than leaning on the
       stylesheet's calc(100% / var(--n)). WebKit has long-standing trouble
       resolving a calc() flex-basis that references a custom property, and
       when it gives up the frames collapse to zero width — the strip is then
       "open" but shows nothing. Inline values sidestep that entirely. */
    ref.strip.style.width = (frames.length * 100) + '%';

    frames.forEach(function (src) {
      var frame = el('div', 'scr__frame');
      frame.style.flex = '0 0 ' + (100 / frames.length) + '%';
      frame.setAttribute('data-src', src);
      ref.strip.appendChild(frame);
    });
  }

  function paintCard(app) {
    var ref = cards[app.id];
    if (!ref) return;

    ref.name.textContent = app.name;
    ref.genre.textContent = app.genre || '';

    if (app.icon) {
      ref.wall.style.backgroundImage = 'url("' + app.icon + '")';
      ref.icon.style.backgroundImage = 'url("' + app.icon + '")';
    }

    ref.shots = app.shots || [];
    ref.card.classList.toggle('has-shots', ref.shots.length > 0);
    buildStrip(ref);

    /* Title — a link unless the listing is gone. */
    ref.title.textContent = '';
    if (app.url && !app.delisted) {
      var a = el('a');
      a.href = app.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.appendChild(document.createTextNode(app.name));
      a.appendChild(el('span', 'ext', ' ↗'));
      ref.title.appendChild(a);
    } else {
      ref.title.appendChild(document.createTextNode(app.name));
    }

    /* Footer facts */
    ref.foot.textContent = '';
    ref.foot.appendChild(el('span', 'app__role', app.role));
    if (app.rating && app.ratings) {
      ref.foot.appendChild(el('span', 'app__rating',
        '★ ' + app.rating.toFixed(1) + ' (' + app.ratings + ')'));
    }
    if (app.version) {
      ref.foot.appendChild(el('span', null, 'v' + app.version));
    }
    if (app.delisted) {
      ref.foot.appendChild(el('span', 'app__off', 'listing unavailable'));
    }

    tintFromIcon(app.icon).then(function (tint) {
      if (tint) ref.card.style.setProperty('--tint', tint);
    });
  }

  function renderApps(list) {
    var grid = $('#appsGrid');
    if (!grid) return;
    var frag = document.createDocumentFragment();
    list.forEach(function (app, i) {
      var card = buildCard(app);
      card.style.setProperty('--d', (i % 5) * 60 + 'ms');
      frag.appendChild(card);
      paintCard(app);
    });
    grid.appendChild(frag);
    updateFilterCounts(list);
    initTapReveal();
  }

  /* On touch there is no hover, so tapping a device toggles its screenshots.
     Loading them up front instead would mean pulling ~40 images over a phone
     connection that nobody asked for.

     Handlers go on every card rather than behind a load-time media check: a
     device's hover capability is not fixed (an iPad gains a pointer the moment
     a keyboard is attached, and some browsers report it wrongly on first
     paint). Whether a given interaction should toggle is decided per event
     from its pointerType, and the hint is hidden by a media query, which
     re-evaluates live. */
  function initTapReveal() {
    $$('#appsGrid .app.has-shots').forEach(function (card) {
      var phone = $('.phone', card);
      // Runs again after the live refresh, in case a card only gained
      // screenshots then — bind each device exactly once.
      if (!phone || card.dataset.tapBound) return;
      card.dataset.tapBound = '1';

      phone.appendChild(el('span', 'phone__hint', 'tap to preview'));

      function toggle() {
        var ref = cards[card.dataset.id];
        if (ref) ref.prime();
        // One open at a time, so only one strip animates.
        $$('#appsGrid .app.is-showing').forEach(function (other) {
          if (other !== card) other.classList.remove('is-showing');
        });
        var opening = card.classList.toggle('is-showing');
        var hint = card.querySelector('.phone__hint');
        if (hint && opening && !card.classList.contains('shots-ready')) {
          hint.textContent = 'loading…';
        }
        dbgRender();
      }

      /* Driven from pointer events rather than `click`: touch browsers only
         synthesize clicks on elements they consider interactive, and a plain
         styled <div> is not one — the tap never arrived. Tracking the pointer
         also lets a scroll that starts on a device be told apart from a tap. */
      var x0 = 0, y0 = 0, dragged = false, lastFire = 0;

      /* Both paths are wired because either can go missing: iOS turns a touch
         into `pointercancel` the moment it suspects a scroll, and some touch
         browsers never synthesize `click` on a non-interactive element. The
         timestamp collapses the pair when both do arrive. */
      function attemptToggle(e, via) {
        dbgTap(via + (e.pointerType ? '/' + e.pointerType : ''));
        // A real pointer on a hover-capable machine already reveals on hover.
        var touched = e.pointerType === 'touch' || e.pointerType === 'pen';
        if (!touched && window.matchMedia('(hover: hover)').matches) return;
        var now = Date.now();
        if (now - lastFire < 500) return;
        lastFire = now;
        toggle();
      }

      phone.addEventListener('pointerdown', function (e) {
        x0 = e.clientX; y0 = e.clientY; dragged = false;
      });
      phone.addEventListener('pointermove', function (e) {
        if (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10) {
          dragged = true;
        }
      });
      phone.addEventListener('pointerup', function (e) {
        if (dragged) return;
        attemptToggle(e, 'up');
      });
      phone.addEventListener('click', function (e) {
        e.preventDefault();
        attemptToggle(e, 'click');
      });
      phone.addEventListener('touchend', function (e) {
        if (dragged) return;
        attemptToggle({ pointerType: 'touch' }, 'touchend');
      });
    });
  }

  function updateFilterCounts(list) {
    var counts = { all: list.length };
    list.forEach(function (a) {
      counts[a.framework] = (counts[a.framework] || 0) + 1;
    });
    $$('[data-count-for]').forEach(function (n) {
      var v = counts[n.getAttribute('data-count-for')] || 0;
      n.textContent = String(v);
    });
  }

  /* Live refresh. Query the US storefront first (canonical names), then IN for
     India-only listings. Any failure just leaves the baked snapshot in place. */
  function refreshLive(list) {
    if (!IDS.length || !window.fetch) return;
    var url = function (cc) {
      return 'https://itunes.apple.com/lookup?id=' + IDS.join(',') + '&country=' + cc;
    };
    var get = function (cc) {
      return fetch(url(cc), { mode: 'cors' })
        .then(function (r) { return r.ok ? r.json() : { results: [] }; })
        .catch(function () { return { results: [] }; });
    };

    Promise.all([get('us'), get('in')]).then(function (res) {
      var live = Object.create(null);
      // IN first so US overwrites it where both exist.
      [res[1], res[0]].forEach(function (payload) {
        (payload.results || []).forEach(function (r) { live[String(r.trackId)] = r; });
      });

      var found = 0;
      list.forEach(function (app) {
        var r = live[app.id];
        if (!r) return;
        found += 1;
        app.name = r.trackName || app.name;
        app.genre = r.primaryGenreName || app.genre;
        app.icon = r.artworkUrl512 || r.artworkUrl100 || app.icon;
        app.url = r.trackViewUrl || app.url;
        app.version = r.version || app.version;
        app.rating = r.averageUserRating || 0;
        app.ratings = r.userRatingCount || 0;
        /* Only take live screenshots when Apple actually returns some. The
           Lookup API reports an empty array for most recent listings, which
           would otherwise wipe out the ones baked in from the listing pages. */
        var liveShots = (r.screenshotUrls && r.screenshotUrls.length
          ? r.screenshotUrls
          : (r.ipadScreenshotUrls || [])).slice(0, 5);
        if (liveShots.length) app.shots = liveShots;
        app.delisted = false;
        paintCard(app);
      });

      var tag = $('#liveTag');
      var count = $('#liveCount');
      if (found) {
        if (tag) {
          tag.setAttribute('data-state', 'live');
          $('#liveTagText').textContent = 'live';
        }
        if (count) count.textContent = String(found);
      } else if (count) {
        count.textContent = String(list.length);
      }

      initTapReveal();   // catch any card that only gained shots just now
    });
  }

  function initFilters() {
    var chips = $$('.chip[data-filter]');
    var empty = $('#appsEmpty');
    if (!chips.length) return;

    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var want = chip.getAttribute('data-filter');
        chips.forEach(function (c) {
          c.setAttribute('aria-pressed', String(c === chip));
        });
        var shown = 0;
        $$('#appsGrid .app').forEach(function (card) {
          var ok = want === 'all' || card.dataset.framework === want;
          card.hidden = !ok;
          if (ok) shown += 1;
        });
        if (empty) empty.hidden = shown !== 0;
      });
    });
  }

  /* --------------------------------------- 5. reveal, counters, nav state */
  function initReveal() {
    var items = $$('.rise');
    if (reduceMotion || !('IntersectionObserver' in window)) {
      items.forEach(function (n) { n.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    items.forEach(function (n) { io.observe(n); });
  }

  function initCounters() {
    var nums = $$('.stat__num[data-count]');
    nums.forEach(function (node) {
      var target = parseFloat(node.getAttribute('data-count'));
      var suffix = node.getAttribute('data-suffix') || '';
      var decimals = parseInt(node.getAttribute('data-decimals') || '0', 10);
      var fmt = function (v) {
        return (decimals ? v.toFixed(decimals) : String(Math.round(v))) + suffix;
      };
      var text = document.createTextNode(reduceMotion ? fmt(target) : fmt(0));
      node.insertBefore(text, node.firstChild);
      if (reduceMotion) return;

      var run = function () {
        var t0 = performance.now();
        var dur = 1100;
        (function tick(now) {
          var p = Math.min(1, (now - t0) / dur);
          var eased = 1 - Math.pow(1 - p, 3);
          text.nodeValue = fmt(target * eased);
          if (p < 1) window.requestAnimationFrame(tick);
        })(t0);
      };

      if (!('IntersectionObserver' in window)) { run(); return; }
      var io = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        run();
      }, { threshold: 0.4 });
      io.observe(node);
    });
  }

  function initNav() {
    var prog = $('#prog');
    var links = $$('.nav__links a');
    var sections = links.map(function (a) {
      return document.querySelector(a.getAttribute('href'));
    });
    var queued = false;

    function update() {
      queued = false;
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      if (prog) {
        prog.style.width = (max > 0 ? (window.scrollY / max) * 100 : 0) + '%';
      }
      var mark = window.scrollY + window.innerHeight * 0.3;
      var active = -1;
      sections.forEach(function (sec, i) {
        if (sec && sec.offsetTop <= mark) active = i;
      });
      links.forEach(function (a, i) {
        a.classList.toggle('is-active', i === active);
      });
    }

    window.addEventListener('scroll', function () {
      if (queued) return;
      queued = true;
      window.requestAnimationFrame(update);
    }, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();
  }

  /* ------------------------------------------------- 6. command palette */
  var COMMANDS = [
    { k: '#', label: 'About — summary & metrics', href: '#about' },
    { k: '#', label: 'Stack — technical skills', href: '#stack' },
    { k: '#', label: 'Work — professional experience', href: '#work' },
    { k: '#', label: 'Apps — shipped on the App Store', href: '#apps' },
    { k: '#', label: 'Recognition — Bright Beginner Award', href: '#award' },
    { k: '#', label: 'Education — B.E. Computer Engineering', href: '#education' },
    { k: '#', label: 'Contact — get in touch', href: '#contact' },
    { k: '↓', label: 'Download résumé (PDF)', href: 'DARSHAN_RESUME.pdf', dl: true },
    { k: '@', label: 'Email darshan535347@gmail.com', href: 'mailto:darshan535347@gmail.com' },
    { k: '↗', label: 'Open LinkedIn profile',
      href: 'https://www.linkedin.com/in/darshan-anghan4442', blank: true }
  ];

  function initCmdk() {
    var modal = $('#cmdk');
    var input = $('#cmdkInput');
    var list = $('#cmdkList');
    var opener = $('#cmdkOpen');
    if (!modal || !input || !list) return;

    var matches = COMMANDS.slice();
    var sel = 0;
    var lastFocus = null;

    function render() {
      list.textContent = '';
      if (!matches.length) {
        list.appendChild(el('li', 'cmdk__none', 'No matches.'));
        return;
      }
      matches.forEach(function (cmd, i) {
        var li = el('li');
        var btn = el('button', 'cmdk__item');
        btn.type = 'button';
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(i === sel));
        btn.appendChild(el('span', 'cmdk__k', cmd.k));
        btn.appendChild(el('span', null, cmd.label));
        btn.appendChild(el('span', 'cmdk__hint', cmd.href.replace(/^mailto:/, '')));
        btn.addEventListener('click', function () { run(cmd); });
        btn.addEventListener('mousemove', function () {
          if (sel === i) return;
          sel = i;
          render();
        });
        li.appendChild(btn);
        list.appendChild(li);
      });
    }

    function open() {
      lastFocus = document.activeElement;
      modal.hidden = false;
      document.body.classList.add('is-locked');
      input.value = '';
      matches = COMMANDS.slice();
      sel = 0;
      render();
      // Wait a frame so the transition runs from its start state — and because
      // the panel is still `visibility: hidden` until `is-open` lands, which
      // would make focus() a no-op.
      window.requestAnimationFrame(function () {
        modal.classList.add('is-open');
        void modal.offsetHeight;   // flush the style change before focusing
        input.focus();
      });
    }

    function close() {
      modal.classList.remove('is-open');
      document.body.classList.remove('is-locked');
      window.setTimeout(function () { modal.hidden = true; }, 220);
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    function run(cmd) {
      close();
      if (cmd.blank) {
        window.open(cmd.href, '_blank', 'noopener');
      } else if (cmd.dl) {
        var a = el('a');
        a.href = cmd.href;
        a.download = '';
        a.click();
      } else {
        window.location.href = cmd.href;
      }
    }

    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      matches = COMMANDS.filter(function (c) {
        return !q || c.label.toLowerCase().indexOf(q) !== -1
          || c.href.toLowerCase().indexOf(q) !== -1;
      });
      sel = 0;
      render();
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) {
        e.preventDefault();
        sel = matches.length ? (sel + 1) % matches.length : 0;
        render();
      } else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) {
        e.preventDefault();
        sel = matches.length ? (sel - 1 + matches.length) % matches.length : 0;
        render();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (matches[sel]) run(matches[sel]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });

    modal.addEventListener('click', function (e) {
      if (e.target === modal) close();
    });

    if (opener) {
      opener.addEventListener('click', open);
      // The binding is Cmd+K / Ctrl+K — label it for the platform in front of us.
      var isApple = /Mac|iPhone|iPad|iPod/.test(navigator.platform || '')
        || /Mac OS X/.test(navigator.userAgent);
      if (!isApple) {
        var kbd = opener.querySelector('kbd');
        if (kbd) kbd.textContent = 'Ctrl K';
      }
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (modal.hidden) { open(); } else { close(); }
      } else if (e.key === '/' && modal.hidden
        && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
        e.preventDefault();
        open();
      }
    });
  }

  /* ------------------------------------------------------------ bootstrap */
  function start() {
    var snapshot = (window.APP_SNAPSHOT || []).slice();
    renderApps(snapshot);
    initFilters();
    initReveal();
    initExperience();   // must precede initCounters — it sets data-count
    initCounters();
    initNav();
    initCmdk();
    initHero();
    refreshLive(snapshot);
    runBoot();
    dbgRender();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
