/* global landRows */
"use strict";

const root = document.documentElement;
const theme = document.querySelector("#theme");
const motion = document.querySelector("#motion");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const menu = document.querySelector("#menu");
const links = document.querySelector("#links");

function setMenu(open) {
  links.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
}

menu.addEventListener("click", () => {
  const open = !links.classList.contains("open");
  setMenu(open);
  if (open) links.querySelector("a").focus({ preventScroll: true });
});
document.addEventListener("focusin", (event) => {
  if (event.target !== menu && !links.contains(event.target)) setMenu(false);
});
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target)) setMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && links.classList.contains("open")) {
    setMenu(false);
    menu.focus();
  }
});

const sections = [...links.querySelectorAll("a")].map((link) => ({ link, section: document.querySelector(link.hash) }));
const nativeScrollProgress = CSS.supports("animation-timeline: scroll()");
let progressFrame = 0;
let activeSection;
function queueProgress() {
  if (progressFrame) return;
  progressFrame = requestAnimationFrame(() => {
    progressFrame = 0;
    const marker = innerHeight * .4;
    const current = sections.find(({ section }) => {
      const rect = section.getBoundingClientRect();
      return rect.top <= marker && rect.bottom > marker;
    });
    const distance = root.scrollHeight - root.clientHeight;
    const progress = distance > 0 ? Math.max(0, scrollY / distance) : 0;
    if (activeSection !== current) {
      activeSection?.link.removeAttribute("aria-current");
      current?.link.setAttribute("aria-current", "location");
      activeSection = current;
    }
    if (reducedMotion.matches || !nativeScrollProgress) {
      document.querySelector(".reading-progress").style.transform = "scaleX(" + progress + ")";
    }
  });
}
window.addEventListener("scroll", queueProgress, { passive: true });
window.addEventListener("resize", queueProgress);
reducedMotion.addEventListener("change", queueProgress);
queueProgress();

const reveal = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.add("visible");
    reveal.unobserve(entry.target);
  }
});
document.querySelectorAll("[data-reveal]").forEach((element) => reveal.observe(element));

function showPanel(buttons, selected, key, prefix = "") {
  for (const button of buttons) {
    const active = button.dataset[key] === selected;
    const id = prefix + button.dataset[key];
    button.setAttribute("aria-controls", id);
    button.setAttribute("aria-pressed", String(active));
    document.getElementById(id).hidden = !active;
  }
}

const steps = [...document.querySelectorAll("[data-story]")];
const nextStory = document.querySelector("#next-story");
let storyIndex = 0;
function selectStory(index) {
  storyIndex = index;
  showPanel(steps, steps[index].dataset.story, "story", "story-");
  document.querySelector("#step-label").textContent = "Step " + (index + 1) + " of " + steps.length;
  nextStory.firstChild.textContent = index === steps.length - 1 ? "Start over " : "Next ";
}
steps.forEach((button, index) => button.addEventListener("click", () => selectStory(index)));
nextStory.addEventListener("click", () => {
  const next = (storyIndex + 1) % steps.length;
  if (next === 0) {
    threshold.value = threshold.defaultValue;
    filterRoles();
    setDraft(false);
    setStage(0);
  }
  selectStory(next);
});
selectStory(0);

const threshold = document.querySelector("#threshold");
const chart = document.querySelector("#bars");
const scores = [52,54,58,60,61,62,64,66,68,69,70,70,72,73,73,74,75,75,76,78,80,80,81,82,83,85,86,90,93,96];
const bars = scores.map((score, i) => {
  const bar = document.createElementNS(chart.namespaceURI, "rect");
  const heat = score >= 90 ? "#ff9a1f" : score >= 82 ? "#29bce7" : "var(--accent-600)";
  bar.style.setProperty("--heat", heat);
  const height = (score - 45) * 2.6;
  bar.setAttribute("x", i * 18 + 1);
  bar.setAttribute("y", 140 - height);
  bar.setAttribute("width", 14);
  bar.setAttribute("height", height);
  bar.setAttribute("rx", 2);
  bar.style.setProperty("--delay", i * 9 + "ms");
  chart.append(bar);
  return bar;
});
function filterRoles() {
  const minimum = threshold.valueAsNumber;
  bars.forEach((bar, i) => bar.classList.toggle("selected", scores[i] >= minimum));
  const count = scores.filter(score => score >= minimum).length;
  document.querySelector("#role-count").textContent = count;
  document.querySelector('output[for="threshold"]').value = minimum + "%";
  threshold.setAttribute("aria-valuetext", minimum + "% minimum, " + count + " of 30 roles");
}
threshold.addEventListener("input", filterRoles);
filterRoles();

const rewrite = document.querySelector("#rewrite");
function setDraft(drafted) {
  const sheets = document.querySelector(".sheets");
  sheets.classList.toggle("drafted", drafted);
  sheets.querySelector(".change-list").hidden = drafted;
  sheets.querySelector("p").hidden = !drafted;
  rewrite.textContent = drafted ? "Show commits" : "Draft resume bullet";
}
rewrite.addEventListener("click", () => setDraft(!document.querySelector(".sheets").classList.contains("drafted")));
document.querySelector("#replay").addEventListener("click", () => {
  for (const animation of document.querySelector(".mail-flow").getAnimations({ subtree: true })) {
    animation.currentTime = 0;
  }
});

const stages = [
  ["Role saved", "Mark applied"],
  ["Application sent", "Add interview"],
  ["Interview booked", "Reset"],
];
const advance = document.querySelector("#advance");
let stage = 0;
function setStage(index) {
  stage = index;
  document.querySelector(".role-card").style.setProperty("--stage", stage);
  document.querySelector("#stage-label").textContent = stages[stage][0];
  advance.textContent = stages[stage][1];
}
advance.addEventListener("click", () => setStage((stage + 1) % stages.length));

const views = [...document.querySelectorAll("[data-view]")];
const demoImage = document.querySelector("#demo-image");
const caption = document.querySelector("#demo-caption");
const viewer = document.querySelector("#viewer");
const expanded = viewer.querySelector("img");
const callout = document.querySelector(".callout");
const highlights = {
  today: [31, 80, "Your next follow-up"],
  applications: [82, 62, "Interview booked"],
  detail: [49, 58, "Skills in common"],
  "applications-analytics": [69, 49, "From reply to interview"],
  profile: [36, 42, "Profile strength"],
  resume: [84, 38, "Choose a layout"],
};
let selectedView = 0;

function selectView(index) {
  selectedView = (index + views.length) % views.length;
  const active = views[selectedView];
  for (const button of views) button.setAttribute("aria-pressed", String(button === active));
  const variant = root.dataset.theme === "dark" ? "-dark" : "";
  demoImage.src = "screens/" + active.dataset.view + variant + ".webp";
  const [x, y, note] = highlights[active.dataset.view];
  const frame = demoImage.parentElement;
  frame.style.setProperty("--spot-x", x + "%");
  frame.style.setProperty("--spot-y", y + "%");
  callout.classList.toggle("left", x > 55);
  callout.querySelector("b").textContent = note;
  for (const animation of callout.getAnimations()) animation.currentTime = 0;
  demoImage.alt = active.dataset.description;
  caption.textContent = active.dataset.description;
  if (viewer.open) showExpanded();
}

function showExpanded() {
  expanded.src = demoImage.src;
  expanded.alt = demoImage.alt;
  viewer.querySelector("strong").textContent = views[selectedView].textContent.trim();
  expanded.parentElement.scrollLeft = 0;
}

selectView(selectedView);
views.forEach((button, index) => button.addEventListener("click", () => selectView(index)));
document.querySelectorAll("[data-step]").forEach(button => {
  button.addEventListener("click", () => selectView(selectedView + Number(button.dataset.step)));
});
document.querySelector("#expand").addEventListener("click", () => {
  showExpanded();
  viewer.showModal();
});
viewer.querySelector(".close").addEventListener("click", () => viewer.close());
viewer.addEventListener("click", event => {
  if (event.target === viewer) viewer.close();
});
viewer.addEventListener("keydown", event => {
  if (event.key === "ArrowLeft") selectView(selectedView - 1);
  if (event.key === "ArrowRight") selectView(selectedView + 1);
});
new IntersectionObserver(([entry]) => {
  entry.target.classList.toggle("in-view", entry.isIntersecting);
}, { threshold: .3 }).observe(document.querySelector(".explanation"));

const services = [...document.querySelectorAll(".tool-list button")];
let serviceIndex = 0;
function selectService(index) {
  serviceIndex = index;
  showPanel(services, services[index].dataset.service, "service", "service-");
}
selectService(0);
for (const control of document.querySelectorAll("[data-service]")) {
  control.addEventListener("click", () => selectService(services.findIndex(button => button.dataset.service === control.dataset.service)));
}
function openPrivacy() {
  if (location.hash === "#privacy") document.getElementById("privacy").open = true;
}
document.querySelector('footer a[href="#privacy"]').addEventListener("click", () => {
  document.getElementById("privacy").open = true;
});
window.addEventListener("hashchange", openPrivacy);
openPrivacy();

// Keep versioned download links usable even when GitHub's API is unavailable.
const releases = "https://api.github.com/repos/Arya-shivam/almanac-releases/releases/latest";
async function refreshInstallers() {
  const response = await fetch(releases, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) return;
  const { assets } = await response.json();
  const downloads = new Map([
    ["windows", /_x64-setup\.exe$/i],
    ["mac", /_x64\.dmg$/i],
    ["silicon", /_aarch64\.dmg$/i],
  ]);
  for (const [platform, pattern] of downloads) {
    const file = assets.find((asset) => pattern.test(asset.name));
    if (!file?.browser_download_url?.startsWith("https://github.com/Arya-shivam/almanac-releases/releases/download/")) continue;
    let link = document.querySelector('[data-os="' + platform + '"]');
    if (platform === "silicon" && !link) {
      const intel = document.querySelector('[data-os="mac"]');
      link = intel.cloneNode(true);
      link.dataset.os = platform;
      link.querySelector("small").textContent = "Apple Silicon";
      intel.after(link);
    }
    link.href = file.browser_download_url;
  }
}
refreshInstallers().catch(() => {});

// Both illustrations use logical coordinates and a single clock. Dragging the globe
// changes longitude independently of the clock, even when motion is paused.
const globe = document.getElementById("globe");
const terrain = document.getElementById("terrain");
const globeContext = globe.getContext("2d");
let sky = globeContext;
const earthLayer = document.createElement("canvas");
const earthContext = earthLayer.getContext("2d");
let renderedLongitude;
const waves = terrain.getContext("2d");
const tau = Math.PI * 2;
const radians = Math.PI / 180;
const radius = 191;
const pole = 21 * radians;
const tilt = -12 * radians;
const cosPole = Math.cos(pole);
const sinPole = Math.sin(pole);
let rotation = 48;
let drag = null;
let paused = reducedMotion.matches;
let visible = false;
let elapsed = 0;
let lastFrame = 0;
let request = 0;
let colors;

function readColors() {
  const styles = getComputedStyle(root);
  const color = (name) => styles.getPropertyValue(name).trim();
  renderedLongitude = undefined;
  const dark = root.dataset.theme === "dark";
  colors = {
    dark,
    paper: color("--background-full"),
    ink: color("--text-primary"),
    secondary: dark ? "#91bcff" : "#3265e7",
    signal: color("--ember"),
    line: dark ? "#386bd3" : "#95bcff",
  };
  document.querySelector('meta[name="theme-color"]').content = colors.paper;
  theme.setAttribute("aria-label", root.dataset.theme === "dark" ? "Use light theme" : "Use dark theme");
}

function fit(canvas) {
  const density = Math.min(1.5, Math.max(window.devicePixelRatio || 1, canvas === globe && canvas.clientWidth < 560 ? 1.5 : 1));
  canvas.width = Math.round(canvas.clientWidth * density);
  canvas.height = Math.round(canvas.clientHeight * density);
}

function dot(context, x, y, size) {
  context.moveTo(x + size, y);
  context.arc(x, y, size, 0, tau);
}

function circle(x, y, size, color, alpha = 1) {
  sky.globalAlpha = alpha;
  sky.fillStyle = color;
  sky.beginPath();
  dot(sky, x, y, size);
  sky.fill();
}

// Space samples equally along each parallel so the poles stay legible.
const land = [];
landRows.forEach((ranges, row) => {
  const latitude = (90 - row * 1.5) * radians;
  const parallel = Math.cos(latitude);
  const step = 1.5 / parallel;
  for (let i = 0; i < ranges.length; i += 2) {
    for (let longitude = ranges[i]; longitude < ranges[i + 1]; longitude += step) {
      land.push([Math.cos(longitude * radians) * parallel, Math.sin(longitude * radians) * parallel, Math.sin(latitude)]);
    }
  }
});

function drawEarth(longitude) {
  sky.save();
  sky.rotate(tilt);
  const ocean = sky.createRadialGradient(-75, -110, 0, 0, 0, radius);
  ocean.addColorStop(0, colors.dark ? "#1f4eb5" : "#ffffff");
  ocean.addColorStop(.85, colors.dark ? "#081744" : "#e2f2ff");
  ocean.addColorStop(1, colors.dark ? "#183179" : "#b9d9ff");
  circle(0, 0, radius, ocean);
  sky.strokeStyle = colors.line;
  sky.lineWidth = .85;
  sky.stroke();
  sky.globalAlpha = .58;
  sky.lineWidth = .65;
  sky.beginPath();
  for (let latitude = -75; latitude <= 75; latitude += 15) {
    const r = radius * Math.cos(latitude * radians);
    const y = -radius * Math.sin(latitude * radians) * cosPole;
    sky.moveTo(r, y);
    sky.ellipse(0, y, r, r * sinPole, 0, 0, tau);
  }
  for (let meridian = 0; meridian < 180; meridian += 15) {
    const angle = (meridian - longitude) * radians;
    for (let k = 0; k <= 120; k++) {
      const a = k * tau / 120;
      const x = radius * Math.sin(angle) * Math.cos(a);
      const y = radius * (Math.cos(angle) * Math.cos(a) * sinPole - Math.sin(a) * cosPole);
      if (k === 0) sky.moveTo(x, y);
      else sky.lineTo(x, y);
    }
  }
  sky.stroke();
  const sin = Math.sin(longitude * radians);
  const cos = Math.cos(longitude * radians);
  sky.beginPath();
  for (const [x, y, z] of land) {
    const depth = x * cos + y * sin;
    const front = depth * cosPole + z * sinPole;
    if (front < .025) continue;
    dot(sky, radius * (y * cos - x * sin), radius * (depth * sinPole - z * cosPole), .68 + front * .85);
  }
  sky.globalAlpha = .88;
  const continents = sky.createLinearGradient(-160, -135, 140, 140);
  continents.addColorStop(0, colors.dark ? "#6bd8ff" : "#3265e7");
  continents.addColorStop(.55, colors.dark ? "#cbf5ff" : "#112069");
  continents.addColorStop(1, colors.dark ? "#ffc662" : "#3265e7");
  sky.fillStyle = continents;
  sky.fill();
  sky.restore();
}

function orbit(angle, width, height, front) {
  sky.save();
  sky.rotate(angle * radians);
  sky.globalAlpha = front ? .65 : .45;
  sky.strokeStyle = colors.secondary;
  sky.lineWidth = .85;
  sky.beginPath();
  sky.ellipse(0, 0, width, height, 0, front ? 0 : Math.PI, front ? Math.PI : tau);
  sky.stroke();
  sky.restore();
}

function drawDial() {
  sky.strokeStyle = colors.secondary;
  sky.lineWidth = .8;
  sky.globalAlpha = .44;
  sky.beginPath();
  for (let i = 0; i < 180; i++) {
    const a = i * tau / 180;
    const end = i % 15 === 0 ? 242 : i % 5 === 0 ? 235 : 231;
    sky.moveTo(227 * Math.cos(a), 227 * Math.sin(a));
    sky.lineTo(end * Math.cos(a), end * Math.sin(a));
  }
  sky.stroke();
  sky.globalAlpha = .5;
  sky.strokeStyle = colors.line;
  sky.beginPath();
  sky.arc(0, 0, 218, 0, tau);
  sky.stroke();
  sky.beginPath();
  sky.ellipse(0, 0, 303, 249, -.14, 0, tau);
  sky.setLineDash([3, 5]);
  sky.stroke();
  sky.setLineDash([]);
  for (const x of [-300, 300]) {
    for (const y of [-224, 224]) {
      sky.strokeStyle = colors.secondary;
      sky.beginPath();
      sky.moveTo(x - 5, y);
      sky.lineTo(x + 5, y);
      sky.moveTo(x, y - 5);
      sky.lineTo(x, y + 5);
      sky.stroke();
    }
  }
}

const paths = [
  [-161, -192, -155, -55, -59, -82],
  [210, -156, 125, -200, 56, -39],
  [280, 54, 192, -64, 139, 27],
  [140, 210, 152, 66, 56, -39],
  [-210, 150, -87, 170, -55, 66],
  [-280, -42, -209, -129, -59, -82],
];
const satellites = [...document.querySelectorAll(".satellite")];
let hovered = -1;
satellites.forEach((link, index) => {
  function highlight() {
    hovered = index;
    requestGlobeDraw();
  }
  function clearHighlight() {
    if (hovered === index) hovered = -1;
    requestGlobeDraw();
  }
  link.addEventListener("pointerenter", highlight);
  link.addEventListener("pointerleave", clearHighlight);
  link.addEventListener("focus", highlight);
  link.addEventListener("blur", clearHighlight);
});

function drawPaths(seconds) {
  paths.forEach(([x, y, cx, cy, endX, endY], index) => {
    const active = index === hovered;
    const phase = (seconds / 4 + index * .37) % 1;
    sky.save();
    if (active) {
      sky.shadowColor = colors.signal;
      sky.shadowBlur = 12;
    }
    sky.lineWidth = active ? 3 : 1.25;
    sky.globalAlpha = hovered >= 0 && !active ? .22 : .92;
    sky.strokeStyle = colors.signal;
    sky.beginPath();
    sky.moveTo(x, y);
    sky.quadraticCurveTo(cx, cy, endX, endY);
    sky.stroke();
    sky.restore();
    if (hovered >= 0 && !active) return;
    const position = (start, control, end) => start * (1 - phase) ** 2 + 2 * control * (1 - phase) * phase + end * phase ** 2;
    const px = position(x, cx, endX);
    const py = position(y, cy, endY);
    circle(px, py, 4, colors.paper);
    circle(px, py, 2.6, colors.signal);
    circle(endX, endY, 10 + phase * 9, colors.signal, .2 * (1 - phase));
    circle(endX, endY, 6, colors.paper);
    circle(endX, endY, 4, colors.signal);
  });
}

function drawGlobe(seconds) {
  sky.setTransform(globe.width / 700, 0, 0, globe.height / 600, globe.width / 2, globe.height / 2);
  sky.clearRect(-350, -300, 700, 600);
  drawDial();
  const rings = [[-25, 322, 118], [23, 299, 99], [-62, 260, 112]];
  for (const ring of rings) orbit(...ring, false);
  const longitude = Math.round((rotation + 12 * Math.sin(seconds * .12)) * 2) / 2;
  if (renderedLongitude !== longitude) {
    sky = earthContext;
    const resolution = earthLayer.width;
    const scale = resolution / (2 * radius + 4);
    sky.setTransform(1, 0, 0, 1, 0, 0);
    sky.clearRect(0, 0, resolution, resolution);
    sky.setTransform(scale, 0, 0, scale, resolution / 2, resolution / 2);
    drawEarth(longitude);
    sky = globeContext;
    renderedLongitude = longitude;
  }
  sky.globalAlpha = 1;
  sky.drawImage(earthLayer, -radius - 2, -radius - 2, 2 * radius + 4, 2 * radius + 4);
  for (const ring of rings) orbit(...ring, true);
  drawPaths(seconds);
  for (const [i, ring] of rings.entries()) {
    const [angle, width, height] = ring;
    const a = seconds * .12 + i * 2.7 + .63;
    const x = width * Math.cos(a);
    const y = height * Math.sin(a);
    if (y < 0 && Math.hypot(x, y) < radius) continue;
    sky.save();
    sky.rotate(angle * radians);
    circle(x, y, 4, colors.ink);
    sky.restore();
  }
}

function drawTerrain(seconds) {
  const w = terrain.clientWidth;
  const h = terrain.clientHeight;
  waves.setTransform(terrain.width / w, 0, 0, terrain.height / h, 0, 0);
  waves.clearRect(0, 0, w, h);
  const t = seconds * .35;
  const columns = Math.ceil(w / 5.5);
  const rows = w < 760 ? 24 : 38;
  for (let row = 0; row < rows; row++) {
    const depth = row / rows;
    const accent = row === 9 || row === 10 || row === rows - 7;
    const warm = row === 9 ? "#ff4d00" : "#ff9a1f";
    waves.fillStyle = accent ? warm : row < 15 ? "#3265e7" : "#32b8fa";
    waves.globalAlpha = accent ? .8 : .24 + depth * .21;
    waves.beginPath();
    for (let j = 0; j <= columns; j++) {
      const u = j / columns;
      const crest = .16 * Math.cos(11 * u + depth * 4 + t) + .11 * Math.sin(19 * u - depth * 3 - t * .6);
      const x = u * w + 8 * Math.sin(10 * u + 4 * depth + t) + 1.5 * (row % 2);
      const y = h * (.51 + depth * .58 - crest - .1 * Math.cos(u * tau));
      dot(waves, x, y, accent ? 1.16 : .68 + .36 * depth);
    }
    waves.fill();
  }
}

const word = document.getElementById("word");
const words = ["career,", "job hunt,", "inbox,", "workday,"];
function draw() {
  drawGlobe(elapsed / 1000);

  const next = words[Math.floor(elapsed / 4600) % words.length];
  if (word.textContent !== next) {
    word.textContent = next;
    word.classList.add("replace");
  }
}
word.addEventListener("animationend", () => word.classList.remove("replace"));

function frame(now) {
  if (now - lastFrame >= 1000 / 30) {
    if (lastFrame) elapsed += Math.min(80, now - lastFrame);
    lastFrame = now;
    draw();
  }
  request = requestAnimationFrame(frame);
}
function syncMotion() {
  cancelAnimationFrame(request);
  lastFrame = 0;
  root.classList.toggle("motion-paused", paused);
  motion.classList.toggle("paused", paused);
  motion.setAttribute("aria-label", paused ? "Play animation" : "Pause animation");
  if (visible && !document.hidden && !paused) request = requestAnimationFrame(frame);
}
function resize() {
  fit(globe);
  earthLayer.width = earthLayer.height = Math.max(1, Math.round(globe.width * (2 * radius + 4) / 700));
  renderedLongitude = undefined;
  draw();
}
readColors();
resize();
new ResizeObserver(resize).observe(globe);
new ResizeObserver(() => {
  fit(terrain);
  drawTerrain(0);
}).observe(terrain);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  entry.target.classList.toggle("hero-visible", visible);
  syncMotion();
}).observe(document.querySelector(".hero"));
document.addEventListener("visibilitychange", syncMotion);
reducedMotion.addEventListener("change", () => {
  paused = reducedMotion.matches;
  syncMotion();
});
motion.hidden = false;
motion.addEventListener("click", () => {
  paused = !paused;
  syncMotion();
});
theme.addEventListener("click", () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  selectView(selectedView);
  try { localStorage.setItem("theme", root.dataset.theme); } catch {}
  readColors();
  draw();
});
let redraw = 0;
function requestGlobeDraw() {
  if (!redraw) redraw = requestAnimationFrame(() => {
    redraw = 0;
    draw();
  });
}
globe.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  globe.setPointerCapture(event.pointerId);
  drag = { x: event.clientX, angle: rotation, width: globe.clientWidth };
});
globe.addEventListener("pointermove", (event) => {
  if (!drag || !globe.hasPointerCapture(event.pointerId)) return;
  rotation = drag.angle - (event.clientX - drag.x) * 260 / drag.width;
  if (paused) requestGlobeDraw();
});
globe.addEventListener("lostpointercapture", () => { drag = null; });

// The download panel shares the hero's pause and reduced-motion settings.
const downloadPanel = document.querySelector("#download");
const compass = downloadPanel.querySelector("video");
const field = document.querySelector("#constellation");
const stars = field.getContext("2d");
let nearDownload = false;
let pointer = null;
let attraction = 0;
let destination = null;
let fieldFrame = 0;
let fieldWidth = 0;
let fieldHeight = 0;
let fieldRings = [];
const starColors = ["#74aeff", "#d7f6ff", "#ffb042"];
const starPaths = new Array(12);
let fieldTime = 0;
let previousTick = 0;

function paintField() {
  const width = fieldWidth;
  const height = fieldHeight;
  if (!width || !height) return;
  stars.setTransform(field.width / width, 0, 0, field.height / height, 0, 0);
  stars.clearRect(0, 0, width, height);
  const lightX = pointer ? pointer.x : width * (.5 + .36 * Math.cos(fieldTime * .32));
  const lightY = pointer ? pointer.y : height * (.5 + .3 * Math.sin(fieldTime * .42));
  const glow = stars.createRadialGradient(lightX, lightY, 0, lightX, lightY, 250);
  glow.addColorStop(0, "rgba(29,99,255,.36)");
  glow.addColorStop(1, "rgba(29,99,255,0)");
  stars.fillStyle = glow;
  stars.fillRect(0, 0, width, height);

  attraction += ((destination ? 1 : 0) - attraction) * .14;
  const target = destination || pointer;
  // Offset each ring to give the outer arcs a gentle twist.
  const centerX = width / 2;
  const centerY = height * .49;
  const turnCosine = Math.cos(fieldTime * .019);
  const turnSine = Math.sin(fieldTime * .019);
  for (let i = 0; i < starPaths.length; i++) starPaths[i] = new Path2D();
  for (const { index, radiusX, radiusY, unit } of fieldRings) {
    const tilt = .28 * Math.sin(index * .12 + fieldTime * .21);
    const cosine = Math.cos(tilt);
    const sine = Math.sin(tilt);
    const pullStrength = target ? attraction * (.45 + .4 * Math.sin(fieldTime * 2 + index)) : 0;
    for (let i = 0; i < unit.length; i += 2) {
      const u = unit[i];
      const v = unit[i + 1];
      const x = (u * turnCosine - v * turnSine) * radiusX;
      const y = (v * turnCosine + u * turnSine) * radiusY;
      const px = centerX + x * cosine - y * sine;
      const py = centerY + x * sine + y * cosine;
      if (px < -24 || px > width + 24 || py < -24 || py > height + 24) continue;
      const dx = px - lightX;
      const dy = py - lightY;
      const distance = dx * dx + dy * dy;
      const energy = distance < 46000 ? Math.exp(-distance / 16500) : 0;
      const pull = ((i / 2 + index) % 5 === 0) ? pullStrength : 0;
      const shiftX = pull ? (target.x - px) * pull : dx * energy * .36;
      const shiftY = pull ? (target.y - py) * pull : dy * energy * .36;
      const color = pull > .35 ? 2 : energy > .45 ? 1 : 0;
      const opacity = Math.min(3, Math.floor((.18 + .28 * Math.abs(px - centerX) / centerX + energy * .46) * (1 - index / 30) * 4));
      dot(starPaths[color * 4 + opacity], px + shiftX, py + shiftY, .95 + energy * 1.3);
    }
  }
  for (let i = 0; i < starPaths.length; i++) {
    stars.fillStyle = starColors[Math.floor(i / 4)];
    stars.globalAlpha = .16 + (i % 4) * .2;
    stars.fill(starPaths[i]);
  }
  stars.globalAlpha = 1;
}

function resizeField() {
  fit(field);
  fieldWidth = field.clientWidth;
  fieldHeight = field.clientHeight;
  const compact = fieldWidth < 650;
  fieldRings = Array.from({ length: compact ? 16 : 22 }, (_, index) => {
    const radiusX = Math.min(fieldWidth * .43, 400) + index * (compact ? 18 : 24);
    const radiusY = fieldHeight * .43 + index * 10;
    const count = Math.ceil(tau * radiusX / (compact ? 19 : 16));
    const unit = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      unit[i * 2] = Math.cos(tau * i / count);
      unit[i * 2 + 1] = Math.sin(tau * i / count);
    }
    return { index, radiusX, radiusY, unit };
  });
  paintField();
}

function animateField(now) {
  if (now - previousTick >= 1000 / 24) {
    if (previousTick) fieldTime += Math.min(80, now - previousTick) / 1000;
    previousTick = now;
    paintField();
  }
  fieldFrame = requestAnimationFrame(animateField);
}

function syncDownload() {
  cancelAnimationFrame(fieldFrame);
  previousTick = 0;
  if (paused || !nearDownload || document.hidden) {
    compass.pause();
    return;
  }
  compass.play().catch(() => {});
  fieldFrame = requestAnimationFrame(animateField);
}

new ResizeObserver(resizeField).observe(field);
new IntersectionObserver(([entry]) => {
  nearDownload = entry.isIntersecting;
  syncDownload();
}).observe(downloadPanel);
let fieldRedraw = 0;
function requestFieldDraw() {
  if (!fieldRedraw) fieldRedraw = requestAnimationFrame(() => {
    fieldRedraw = 0;
    paintField();
  });
}
function moveLight(event) {
  const rect = field.getBoundingClientRect();
  pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  if (paused && !reducedMotion.matches) requestFieldDraw();
}
for (const button of downloadPanel.querySelectorAll(".primary")) {
  button.addEventListener("pointerenter", () => {
    const rect = button.getBoundingClientRect();
    const panel = field.getBoundingClientRect();
    destination = { x: rect.left + rect.width / 2 - panel.left, y: rect.top + rect.height / 2 - panel.top };
  });
  button.addEventListener("pointerleave", () => { destination = null; });
}
downloadPanel.addEventListener("pointermove", moveLight);
downloadPanel.addEventListener("pointerdown", moveLight);
downloadPanel.addEventListener("pointerleave", () => {
  pointer = null;
  if (paused && !reducedMotion.matches) requestFieldDraw();
});
document.addEventListener("visibilitychange", syncDownload);
motion.addEventListener("click", syncDownload);
reducedMotion.addEventListener("change", syncDownload);

const hero = document.querySelector(".hero");
const halo = hero.querySelector(".cursor-halo");
let haloFrame = 0;
let haloX = 0;
let haloY = 0;
hero.addEventListener("pointermove", event => {
  if (paused || event.pointerType !== "mouse") return;
  haloX = event.clientX;
  haloY = event.clientY;
  if (!haloFrame) haloFrame = requestAnimationFrame(() => {
    haloFrame = 0;
    const box = hero.getBoundingClientRect();
    halo.style.transform = "translate(" + (haloX - box.left - 190) + "px," + (haloY - box.top - 190) + "px)";
    halo.style.opacity = "1";
  });
});
hero.addEventListener("pointerleave", () => {
  cancelAnimationFrame(haloFrame);
  haloFrame = 0;
  halo.style.opacity = "0";
});

const showcase = document.querySelector(".showcase");
demoImage.addEventListener("load", () => {
  if (paused || viewer.open) return;
  demoImage.animate([{ opacity: .5, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
    { duration: 360, easing: "cubic-bezier(.16,1,.3,1)" });
});
new IntersectionObserver(([entry]) => {
  callout.classList.toggle("noted", entry.isIntersecting);
}, { rootMargin: "-100px 0px -50px" }).observe(callout);
showcase.addEventListener("pointermove", event => {
  if (paused || event.pointerType !== "mouse") return;
  const box = showcase.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width - .5;
  const y = (event.clientY - box.top) / box.height - .5;
  showcase.style.setProperty("--rx", -y * 4 + "deg");
  showcase.style.setProperty("--ry", x * 5 + "deg");
});
showcase.addEventListener("pointerleave", () => {
  showcase.style.removeProperty("--rx");
  showcase.style.removeProperty("--ry");
});
new IntersectionObserver(([entry]) => {
  entry.target.closest(".demo").classList.toggle("in-frame", entry.isIntersecting);
}, { threshold: .28 }).observe(showcase);
// Run each demonstration only while its panel is visible.
function autoplay(panel, button, { label, advance, announcements, initialDelay }) {
  let onScreen = false;
  let enabled = true;
  let timer;
  function update() {
    clearTimeout(timer);
    const focused = panel.contains(document.activeElement) && document.activeElement !== button;
    const playing = enabled && !paused && !reducedMotion.matches;
    const running = playing && onScreen && !focused && !document.hidden;
    button.hidden = reducedMotion.matches;
    button.textContent = enabled ? "Pause autoplay" : "Resume autoplay";
    button.setAttribute("aria-label", button.textContent + " for " + label);
    button.disabled = paused;
    for (const region of announcements) region.setAttribute("aria-live", running ? "off" : "polite");
    if (running) {
      timer = setTimeout(function tick() {
        const delay = advance();
        timer = setTimeout(tick, delay);
      }, initialDelay);
    }
  }

  function stop() {
    enabled = false;
    update();
  }
  button.addEventListener("click", () => {
    enabled = !enabled;
    update();
  });
  panel.addEventListener("focusin", update);
  panel.addEventListener("focusout", () => queueMicrotask(update));
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    update();
  }, { threshold: .25 }).observe(panel);
  motion.addEventListener("click", update);
  reducedMotion.addEventListener("change", update);
  document.addEventListener("visibilitychange", update);
  update();
  return stop;
}

const storyMoves = [
  [
    [() => { threshold.value = 65; filterRoles(); }, 700],
    [() => { threshold.value = 85; filterRoles(); }, 2100],
  ],
  [[() => setDraft(true), 2900]],
  [],
  [[() => setStage(1), 750], [() => setStage(2), 2100]],
];
let storyMove = 0;
function advanceStory() {
  const move = storyMoves[storyIndex][storyMove++];
  if (move) {
    const [apply, wait] = move;
    apply();
    return wait;
  }
  const next = (storyIndex + 1) % steps.length;
  if (next === 0) {
    threshold.value = threshold.defaultValue;
    filterRoles();
    setDraft(false);
    setStage(0);
  }
  selectStory(next);
  storyMove = 0;
  return next === 2 ? 2900 : 850;
}

const scene = document.querySelector(".scene");
const stopStory = autoplay(scene, document.querySelector("#story-autoplay"), {
  label: "the workflow",
  advance: advanceStory,
  announcements: scene.querySelectorAll("[aria-live]"),
  initialDelay: 600,
});
document.querySelector("#workflow").addEventListener("click", event => {
  if (event.target.closest("[data-story], #next-story, #rewrite, #replay, #advance")) {
    storyMove = 0;
    stopStory();
  }
});
threshold.addEventListener("input", stopStory);

const explanation = document.querySelector(".explanation");
const stopServices = autoplay(explanation, document.querySelector("#services-autoplay"), {
  label: "integrations",
  initialDelay: 2900,
  announcements: [explanation.querySelector(".service-panels")],
  advance() {
    selectService((serviceIndex + 1) % services.length);
    return 3300;
  },
});
for (const control of document.querySelectorAll("[data-service]")) {
  control.addEventListener("click", stopServices);
}
