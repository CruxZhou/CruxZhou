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

async function greetingShapes() {
  const image = new Image();
  image.src = "./greetings.svg";
  await image.decode();
  const mask = document.createElement("canvas");
  mask.width = image.naturalWidth;
  mask.height = image.naturalHeight;
  const pixels = mask.getContext("2d");
  pixels.drawImage(image, 0, 0);
  const half = mask.width / 2;
  const rows = mask.height;

  return [0, half].map((left) => {
    const data = pixels.getImageData(left, 0, half, rows).data;
    const points = [];
    for (let y = 4; y < rows; y += 4) {
      for (let x = 4; x < half; x += 4) {
        if (data[(y * half + x) * 4 + 3] > 135) {
          points.push({ x: width / 2 - half / 2 + x, y: 233 - rows / 2 + y });
        }
      }
    }
    return points;
  });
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
  const [hello, nihao] = await greetingShapes();
  const greeting = pairParticles(hello, nihao, random);
  const stars = Array.from({ length: 190 }, () => {
    const x = 16 + random() * (width - 32);
    const y = 14 + random() * (height - 28);
    return { x, y, originX: x, originY: y, phase: random() * 2 * Math.PI, radius: .55 + random() };
  });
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
      const reach = pointer.touch ? 115 : 91;
      if (distance < reach) {
        const force = (1 - distance / reach) ** 1.6 * 66;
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
    context.fillStyle = "#d0c2f7";

    for (const star of stars) {
      const wave = star.phase + phase;
      dot(star, star.originX + 2.7 * Math.sin(wave), star.originY + 2 * Math.cos(wave),
        wave, .21 + .10 * Math.sin(wave), follow, star.radius);
    }

    context.fillStyle = "#ffffff";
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
