"use strict";

const width = 1000;
const height = 340;
const period = 6.4;
const wall = document.querySelector(".wall");
const canvas = wall.querySelector("canvas");
const context = canvas.getContext("2d");
const controls = document.querySelector(".controls");
const toggle = controls.querySelector("button");
const motion = matchMedia("(prefers-reduced-motion: reduce)");

function clamp(value) {
  return Math.max(0, Math.min(1, value));
}

function ease(value) {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

function randomSource() {
  let state = 1291;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

async function loadMask(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const mask = document.createElement("canvas");
  mask.width = image.naturalWidth;
  mask.height = image.naturalHeight;
  const pixels = mask.getContext("2d");
  pixels.drawImage(image, 0, 0);
  return pixels;
}

function sampleMask(pixels, left, columns, offsetY, spacing) {
  const rows = pixels.canvas.height;
  const data = pixels.getImageData(left, 0, columns, rows).data;
  const offsetX = (width - columns) / 2;
  const points = [];
  for (let y = spacing; y < rows; y += spacing) {
    for (let x = spacing; x < columns; x += spacing) {
      if (data[(y * columns + x) * 4 + 3] > 135) {
        points.push({ x: offsetX + x, y: offsetY + y });
      }
    }
  }
  return points;
}

function pairParticles(start, end, random) {
  const remaining = new Set(end);
  const particles = start.map((from) => {
    let to;
    let distance = Infinity;
    for (const point of remaining) {
      const candidate = (point.x - from.x) ** 2 + (point.y - from.y) ** 2;
      if (candidate < distance) {
        to = point;
        distance = candidate;
      }
    }
    remaining.delete(to);
    return { from, to: to ?? from, fade: to ? 0 : -1 };
  });
  for (const to of remaining) particles.push({ from: to, to, fade: 1 });
  return particles.map((particle) => ({
    ...particle,
    x: particle.from.x,
    y: particle.from.y,
    driftX: (random() - .5) * 55,
    driftY: (random() - .5) * 39,
    phase: random() * 2 * Math.PI,
    radius: 1.44 + random() * .42,
  }));
}

async function startWall() {
  if (!context) return;
  const random = randomSource();
  const [nameMask, greetingMask] = await Promise.all([
    loadMask("./name.svg"),
    loadMask("./greetings.svg"),
  ]);
  const name = sampleMask(nameMask, 0, nameMask.canvas.width, 49, 4)
    .map(({ x, y }) => ({ x, y, originX: x, originY: y, phase: .015 * x - .012 * y }));
  const half = greetingMask.canvas.width / 2;
  const greetingTop = 233 - greetingMask.canvas.height / 2;
  const hello = sampleMask(greetingMask, 0, half, greetingTop, 4);
  const nihao = sampleMask(greetingMask, half, half, greetingTop, 4);
  const greeting = pairParticles(hello, nihao, random);
  const field = [];
  for (let row = 0; row < 16; row++) {
    for (let column = 0; column < 63; column++) {
      const x = 8 + column * 16 + (row % 2) * 8;
      const y = 5 + row * 22;
      const center = Math.exp(-(((x - 500) / 290) ** 2 + ((y - 170) / 106) ** 2));
      field.push({ x, y, originX: x, originY: y, phase: x * .012 + row * .46, opacity: .22 - .15 * center });
    }
  }
  let pointer = null;
  let paused = motion.matches;
  let frame = null;
  let last = null;
  let elapsed = 0;

  function dot(particle, x, y, phase, alpha, follow, radius) {
    if (pointer) {
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const distance = Math.hypot(dx, dy);
      const reach = pointer.touch ? 66 : 50;
      if (distance < reach) {
        const force = (1 - distance / reach) ** 1.5 * 30;
        const angle = distance > .01 ? Math.atan2(dy, dx) : phase;
        x += Math.cos(angle) * force;
        y += Math.sin(angle) * force;
      }
    }
    particle.x += (x - particle.x) * follow;
    particle.y += (y - particle.y) * follow;
    context.globalAlpha = clamp(alpha);
    context.beginPath();
    context.arc(particle.x, particle.y, radius, 0, 2 * Math.PI);
    context.fill();
  }

  function paint(follow) {
    const t = elapsed % period;
    const phase = t * 2 * Math.PI / period;
    const morph = ease((t - 1.55) / 1.17) - ease((t - 4.36) / 1.15);
    const scatter = Math.sin(morph * Math.PI);
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#a091ca";

    for (const particle of field) {
      const wave = particle.phase - phase;
      const x = particle.originX + 3.5 * Math.cos(wave);
      const y = particle.originY + 10 * Math.sin(wave) + 4 * Math.cos(particle.originX * .017 + phase);
      dot(particle, x, y, wave, particle.opacity * (.81 + .19 * Math.cos(wave)), follow, 1.14);
    }

    context.fillStyle = "#ffffff";
    for (const particle of name) {
      const wave = particle.phase + phase;
      dot(particle, particle.originX + .35 * Math.cos(wave), particle.originY + .55 * Math.sin(wave),
        wave, .91 + .07 * Math.sin(wave), follow, 1.61);
    }

    for (const particle of greeting) {
      const wave = particle.phase + phase;
      const { from, to, fade } = particle;
      const x = from.x + (to.x - from.x) * morph + particle.driftX * scatter + .65 * Math.sin(wave);
      const y = from.y + (to.y - from.y) * morph + particle.driftY * scatter + .65 * Math.cos(wave);
      const visibility = fade < 0 ? 1 - morph : fade > 0 ? morph : 1;
      dot(particle, x, y, wave, visibility * (.87 + .12 * Math.sin(wave)), follow, particle.radius);
    }
    context.globalAlpha = 1;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    paint(1);
  }

  function tick(time) {
    const delta = last === null ? 0 : Math.min((time - last) / 1000, .05);
    last = time;
    elapsed += delta;
    paint(1 - Math.exp(-delta * 16));
    frame = requestAnimationFrame(tick);
  }

  function setPaused(value) {
    paused = value;
    toggle.textContent = value ? "Play animation" : "Pause animation";
    if (value) {
      cancelAnimationFrame(frame);
      frame = null;
      pointer = null;
      paint(1);
    } else if (frame === null) {
      last = null;
      frame = requestAnimationFrame(tick);
    }
  }

  function setPointer(event) {
    if (paused || (event.pointerType === "touch" && !event.isPrimary)) return;
    const box = canvas.getBoundingClientRect();
    pointer = {
      x: (event.clientX - box.left) * width / box.width,
      y: (event.clientY - box.top) * height / box.height,
      touch: event.pointerType === "touch",
    };
  }

  wall.addEventListener("pointermove", setPointer);
  wall.addEventListener("pointerdown", setPointer);
  for (const event of ["pointerleave", "pointercancel"]) {
    wall.addEventListener(event, () => { pointer = null; });
  }
  wall.addEventListener("pointerup", (event) => { if (event.pointerType === "touch") pointer = null; });
  toggle.addEventListener("click", () => setPaused(!paused));
  motion.addEventListener("change", (event) => setPaused(event.matches));
  new ResizeObserver(resize).observe(wall);

  resize();
  wall.classList.add("ready");
  controls.hidden = false;
  setPaused(paused);
}

startWall().catch(error => console.error("Could not load the particle greeting.", error));
