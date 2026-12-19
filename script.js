/* =========================================================
   Liquid Glass
   - Gera, para cada elemento .glass, um mapa de deslocamento
     no formato exato dele (retângulo arredondado / pílula / círculo).
   - O mapa entorta o fundo só perto das bordas, como uma lente
     de vidro grosso, com leve aberração cromática.
   - Só ativa onde backdrop-filter: url(#svg) funciona (Chrome/Edge).
     Nos outros navegadores fica o vidro fosco do CSS.
   ========================================================= */
(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const defs = document.getElementById("glass-defs");
  const glassEls = [...document.querySelectorAll(".glass")];

  // Ajuste fino por tipo de elemento
  const PRESETS = {
    card:  { bezel: 28, scale: 80, blur: 11, aberration: 0.06 },
    pill:  { bezel: 16, scale: 40, blur: 4, aberration: 0.08 },
    round: { bezel: 14, scale: 32, blur: 2, aberration: 0.08 },
  };

  const ua = navigator.userAgent;
  const isChromium =
    !!window.chrome &&
    /Chrome|Chromium|Edg\//.test(ua) &&
    !/iPhone|iPad|iPod|Firefox/.test(ua);

  /* ---------- brilho especular que segue o cursor ---------- */
  let px = window.innerWidth * 0.3;
  let py = 0;
  let ticking = false;

  function updateSheen() {
    ticking = false;
    for (const el of glassEls) {
      const r = el.getBoundingClientRect();
      const x = ((px - r.left) / r.width) * 100;
      const y = ((py - r.top) / r.height) * 100;
      el.style.setProperty("--mx", `${x.toFixed(1)}%`);
      el.style.setProperty("--my", `${y.toFixed(1)}%`);
    }
  }

  window.addEventListener(
    "pointermove",
    (e) => {
      px = e.clientX;
      py = e.clientY;
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateSheen);
      }
    },
    { passive: true }
  );
  updateSheen();

  if (!isChromium) return;

  /* ---------- mapa de deslocamento ---------- */
  const mapCache = new Map();

  function radiusOf(el, w, h) {
    const raw = getComputedStyle(el).borderTopLeftRadius;
    let r = raw.endsWith("%") ? (parseFloat(raw) / 100) * Math.min(w, h) : parseFloat(raw) || 0;
    return Math.min(r, w / 2, h / 2);
  }

  function buildMap(w, h, radius, bezel) {
    const key = `${w}x${h}r${radius}b${bezel}`;
    if (mapCache.has(key)) return mapCache.get(key);

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(w, h);
    const data = img.data;

    const hw = w / 2;
    const hh = h / 2;
    const ix = hw - radius;
    const iy = hh - radius;

    for (let y = 0; y < h; y++) {
      const py = y + 0.5 - hh;
      const ay = Math.abs(py);
      const qy = ay - iy;
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - hw;
        const ax = Math.abs(px);
        const qx = ax - ix;

        // distância assinada até a borda do retângulo arredondado
        let dist, nx, ny;
        if (qx > 0 && qy > 0) {
          const len = Math.hypot(qx, qy) || 1;
          dist = len - radius;
          nx = (qx / len) * Math.sign(px);
          ny = (qy / len) * Math.sign(py);
        } else if (qx > qy) {
          dist = qx - radius;
          nx = Math.sign(px);
          ny = 0;
        } else {
          dist = qy - radius;
          nx = 0;
          ny = Math.sign(py);
        }

        const depth = -dist; // > 0 dentro do elemento
        const t = Math.min(Math.max(depth / bezel, 0), 1);
        // perfil convexo: forte na borda, zero no miolo
        const mag = Math.pow(1 - t, 2.4);

        // amostra "para dentro" → a borda mostra o fundo comprimido
        const dx = -nx * mag;
        const dy = -ny * mag;

        const i = (y * w + x) * 4;
        data[i] = 128 + dx * 127;
        data[i + 1] = 128 + dy * 127;
        data[i + 2] = 128;
        data[i + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    const url = canvas.toDataURL("image/png");
    mapCache.set(key, url);
    return url;
  }

  function el(tag, attrs, parent) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function channelMatrix(c) {
    const row = (on) => (on ? "1 0 0 0 0" : "0 0 0 0 0");
    // mantém só um canal (R, G ou B) + alfa
    return [
      c === "r" ? "1 0 0 0 0" : row(false),
      c === "g" ? "0 1 0 0 0" : row(false),
      c === "b" ? "0 0 1 0 0" : row(false),
      "0 0 0 1 0",
    ].join(" ");
  }

  function buildFilter(id, w, h, mapUrl, preset) {
    const old = document.getElementById(id);
    if (old) old.remove();

    const f = el("filter", {
      id,
      x: "0",
      y: "0",
      width: "100%",
      height: "100%",
      filterUnits: "objectBoundingBox",
      "color-interpolation-filters": "sRGB",
    }, defs);

    el("feGaussianBlur", { in: "SourceGraphic", stdDeviation: preset.blur, result: "blur" }, f);
    el("feImage", {
      href: mapUrl,
      x: "0",
      y: "0",
      width: w,
      height: h,
      preserveAspectRatio: "none",
      result: "map",
    }, f);

    const a = preset.aberration;
    const scales = { r: preset.scale, g: preset.scale * (1 + a), b: preset.scale * (1 + 2 * a) };
    for (const c of ["r", "g", "b"]) {
      el("feDisplacementMap", {
        in: "blur",
        in2: "map",
        scale: scales[c].toFixed(2),
        xChannelSelector: "R",
        yChannelSelector: "G",
        result: `d${c}`,
      }, f);
      el("feColorMatrix", { in: `d${c}`, type: "matrix", values: channelMatrix(c), result: c }, f);
    }

    el("feBlend", { in: "r", in2: "g", mode: "screen", result: "rg" }, f);
    el("feBlend", { in: "rg", in2: "b", mode: "screen", result: "rgb" }, f);
    el("feColorMatrix", { in: "rgb", type: "saturate", values: "1.7", result: "sat" }, f);

    const ct = el("feComponentTransfer", { in: "sat" }, f);
    for (const fn of ["feFuncR", "feFuncG", "feFuncB"]) {
      el(fn, { type: "linear", slope: "1.08", intercept: "0" }, ct);
    }
  }

  let uid = 0;

  function refresh(target) {
    const w = Math.round(target.offsetWidth);
    const h = Math.round(target.offsetHeight);
    if (!w || !h) return;

    const preset = PRESETS[target.dataset.glass] || PRESETS.pill;
    const radius = radiusOf(target, w, h);
    const bezel = Math.min(preset.bezel, Math.min(w, h) / 2);
    const sig = `${w}x${h}`;
    if (target.dataset.lgSig === sig) return;
    target.dataset.lgSig = sig;

    if (!target.dataset.lgId) target.dataset.lgId = `lg-${++uid}`;
    const id = target.dataset.lgId;

    buildFilter(id, w, h, buildMap(w, h, radius, bezel), preset);
    target.style.setProperty("--lg-backdrop", `url(#${id})`);
  }

  const ro = new ResizeObserver((entries) => {
    for (const entry of entries) refresh(entry.target);
  });

  glassEls.forEach((g) => {
    refresh(g);
    ro.observe(g);
  });

  document.documentElement.classList.add("lg-refraction");
})();
