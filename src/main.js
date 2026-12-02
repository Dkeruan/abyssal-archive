import "../styles.css";
import "./decrypted-labels.js";
import { blogs, entriesByKey } from "./content.js";
import { siteHref } from "./site-paths.js";

document.documentElement.classList.add("js");

const chapterOrder = [
  { label: "Surface", anchor: "#surface" },
  { label: "Sunlit shelf", anchor: "#descent" },
  { label: "Bio", anchor: "#about" },
  { label: "Projects", anchor: "#projects" },
  { label: "Blogs", anchor: "#blog" },
  { label: "Interests", anchor: "#interests" },
  { label: "Abyss", anchor: "#surface-return" },
];
const depthLabel = document.querySelector("[data-depth-label]");
const depthValue = document.querySelector("[data-depth-value]");
const depthStatus = document.querySelector(".depth-status");
const siteHeader = document.querySelector(".site-header");
const siteNavLinks = [...document.querySelectorAll(".site-nav a[href^='#']")];
const sceneCanvas = document.querySelector("#sea-world");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let sceneController = null;
let sceneGeneration = 0;
const surfaceLightInput = document.querySelector("[data-surface-light-time]");
const surfaceLightReadout = document.querySelector("[data-surface-light-readout]");
let surfaceDayPhase = surfaceLightInput
  ? Math.max(0, Math.min(1, (Number(surfaceLightInput.value) - 6) / 12))
  : 5 / 6;
let currentChapter = "";
let chapterStatusFrame = 0;
let previousScrollY = window.scrollY;
const pointerFocusedProjects = new Set();
const keyboardFocusedProjects = new Set();
const projectPointerPositions = new Map();

function formatSurfaceTime(value) {
  const hour = Math.floor(value);
  const minute = Math.round((value - hour) * 60);
  const hour12 = hour % 12 || 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}

function blendRgb(start, end, amount) {
  const channel = (index) => Math.round(start[index] + (end[index] - start[index]) * amount);
  return `rgb(${channel(0)} ${channel(1)} ${channel(2)})`;
}

function surfaceDaylight(phase) {
  const sunHeight = Math.sin(Math.PI * phase);
  const t = Math.max(0, Math.min(1, sunHeight / 0.82));
  return t * t * (3 - 2 * t);
}

function updateSurfaceTime() {
  if (!surfaceLightInput) return;
  const hour = Number(surfaceLightInput.value);
  surfaceDayPhase = Math.max(0, Math.min(1, (hour - 6) / 12));
  const label = formatSurfaceTime(hour);
  if (surfaceLightReadout) surfaceLightReadout.value = label;
  surfaceLightInput.setAttribute("aria-valuetext", label);

  const daylight = surfaceDaylight(surfaceDayPhase);
  const dusk = Math.pow(Math.max(0, 1 - daylight), 1.15);
  document.documentElement.style.setProperty("--surface-fallback-sky", blendRgb([39, 59, 69], [107, 74, 79], dusk));
  document.documentElement.style.setProperty("--surface-fallback-water", blendRgb([16, 34, 48], [34, 31, 43], dusk * 0.72));
  document.documentElement.style.setProperty("--surface-fallback-glow", `rgba(238, 150, 104, ${(0.04 + dusk * 0.2).toFixed(3)})`);
  sceneController?.setSurfaceTime(surfaceDayPhase);
}

surfaceLightInput?.addEventListener("input", updateSurfaceTime, { passive: true });
updateSurfaceTime();

function syncArtifactFocus() {
  const keyboardKey = keyboardFocusedProjects.values().next().value ?? "";
  const pointerKey = pointerFocusedProjects.values().next().value ?? "";
  const key = keyboardKey || pointerKey;
  sceneController?.setArtifactFocus(key);
  if (!keyboardKey && pointerKey) {
    const position = projectPointerPositions.get(pointerKey) ?? [0, 0];
    sceneController?.setArtifactPointer(pointerKey, position[0], position[1]);
  } else {
    sceneController?.setArtifactPointer("", 0, 0);
  }
}

document.querySelectorAll("[data-project]").forEach((trigger) => {
  const key = trigger.dataset.project;
  const updatePointerPosition = (event) => {
    if (event.pointerType === "touch") return;
    const bounds = trigger.getBoundingClientRect();
    const x = bounds.width ? ((event.clientX - bounds.left) / bounds.width) * 2 - 1 : 0;
    const y = bounds.height ? ((event.clientY - bounds.top) / bounds.height) * 2 - 1 : 0;
    projectPointerPositions.set(key, [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))]);
    if (pointerFocusedProjects.has(key)) syncArtifactFocus();
  };
  trigger.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "touch") return;
    updatePointerPosition(event);
    pointerFocusedProjects.add(key);
    syncArtifactFocus();
  });
  trigger.addEventListener("pointerleave", () => {
    pointerFocusedProjects.delete(key);
    projectPointerPositions.delete(key);
    syncArtifactFocus();
  });
  trigger.addEventListener("pointermove", updatePointerPosition, { passive: true });
  trigger.addEventListener("focus", () => {
    if (trigger.matches(":focus-visible")) keyboardFocusedProjects.add(key);
    syncArtifactFocus();
  });
  trigger.addEventListener("blur", () => {
    keyboardFocusedProjects.delete(key);
    syncArtifactFocus();
  });
});

depthStatus?.setAttribute("aria-live", "polite");
depthStatus?.setAttribute("aria-atomic", "true");

function setChapterStatus(name) {
  const index = chapterOrder.findIndex((chapter) => chapter.label === name);
  if (index < 0 || name === currentChapter) return;

  currentChapter = name;
  document.documentElement.dataset.currentChapter = name;
  if (depthLabel) depthLabel.textContent = name;
  if (depthValue) {
    depthValue.textContent = `${String(index + 1).padStart(2, "0")} / ${String(chapterOrder.length).padStart(2, "0")}`;
  }

  const activeAnchor = chapterOrder[index].anchor;
  siteNavLinks.forEach((link) => {
    if (link.hash === activeAnchor) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
}

function updateChapterStatusFromScroll() {
  chapterStatusFrame = 0;
  updateNavigationFromScroll();
  const scrollMarker = window.scrollY + window.innerHeight * 0.52;
  let activeChapter = chapterOrder[0];

  for (const chapter of chapterOrder) {
    const section = document.querySelector(chapter.anchor);
    if (section && scrollMarker >= section.offsetTop) activeChapter = chapter;
  }

  setChapterStatus(activeChapter.label);
}

function updateNavigationFromScroll() {
  const currentScrollY = window.scrollY;
  const delta = currentScrollY - previousScrollY;
  if (Math.abs(delta) > 2) {
    if (currentScrollY < 36 || delta < 0) siteHeader?.setAttribute("data-nav-state", "visible");
    else siteHeader?.setAttribute("data-nav-state", "away");
  } else if (currentScrollY < 36) {
    siteHeader?.setAttribute("data-nav-state", "visible");
  }
  previousScrollY = currentScrollY;
}

document.addEventListener("focusin", (event) => {
  if (siteHeader?.contains(event.target)) siteHeader.setAttribute("data-nav-state", "visible");
});

function scheduleChapterStatus() {
  if (chapterStatusFrame) return;
  chapterStatusFrame = requestAnimationFrame(updateChapterStatusFromScroll);
}

const projectStages = [...document.querySelectorAll(".project-entry")];
let projectSettleTimer = 0;
let projectSettleReleaseTimer = 0;
let projectSettleActive = false;

function stopProjectSettle() {
  window.clearTimeout(projectSettleTimer);
  if (!projectSettleActive) return;
  window.clearTimeout(projectSettleReleaseTimer);
  projectSettleActive = false;
  const root = document.documentElement;
  const previousBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  window.scrollTo(window.scrollX, window.scrollY);
  root.style.scrollBehavior = previousBehavior;
}

function centerNearbyProject() {
  if (reducedMotion.matches || projectSettleActive || document.querySelector("dialog[open]") || !projectStages.length) return;
  const viewportHeight = window.innerHeight;
  const maxScrollY = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
  let nearest = null;
  for (const stage of projectStages) {
    const bounds = stage.getBoundingClientRect();
    const targetY = Math.max(0, Math.min(maxScrollY, window.scrollY + bounds.top + bounds.height * 0.5 - viewportHeight * 0.5));
    const distance = targetY - window.scrollY;
    if (!nearest || Math.abs(distance) < Math.abs(nearest.distance)) nearest = { targetY, distance };
  }
  const threshold = viewportHeight * 0.08;
  if (!nearest || Math.abs(nearest.distance) < 14 || Math.abs(nearest.distance) > threshold) return;

  projectSettleActive = true;
  window.scrollTo({ top: nearest.targetY, behavior: "smooth" });
  projectSettleReleaseTimer = window.setTimeout(() => { projectSettleActive = false; }, 700);
}

function handleScroll() {
  scheduleChapterStatus();
  if (projectSettleActive) return;
  window.clearTimeout(projectSettleTimer);
  projectSettleTimer = window.setTimeout(centerNearbyProject, 360);
}

function interruptProjectSettle() {
  stopProjectSettle();
}

window.addEventListener("scroll", handleScroll, { passive: true });
window.addEventListener("resize", scheduleChapterStatus, { passive: true });
window.addEventListener("wheel", interruptProjectSettle, { passive: true });
window.addEventListener("touchstart", interruptProjectSettle, { passive: true });
window.addEventListener("pointerdown", interruptProjectSettle, { passive: true });
window.addEventListener("keydown", (event) => {
  if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) interruptProjectSettle();
}, true);
window.addEventListener("scrollend", () => {
  if (!projectSettleActive) return;
  window.clearTimeout(projectSettleReleaseTimer);
  projectSettleActive = false;
}, { passive: true });
scheduleChapterStatus();

function showStaticWater() {
  sceneGeneration += 1;
  sceneController?.dispose();
  sceneController = null;
  document.documentElement.classList.add("scene-fallback-active");
}

async function startScene() {
  const generation = ++sceneGeneration;
  sceneController?.dispose();
  sceneController = null;
  if (reducedMotion.matches) document.documentElement.classList.add("scene-fallback-active");
  else document.documentElement.classList.remove("scene-fallback-active");

  try {
    const { createOceanScene } = await import("./scene.js");
    if (generation !== sceneGeneration) return;
    sceneController = createOceanScene(sceneCanvas, {
      onChapterChange(name) {
        setChapterStatus(name);
      },
    });
    sceneController.setSurfaceTime?.(surfaceDayPhase);
    syncArtifactFocus();
  } catch {
    if (generation === sceneGeneration) showStaticWater();
  }
}

const handleReducedMotionChange = () => startScene();
if (typeof reducedMotion.addEventListener === "function") reducedMotion.addEventListener("change", handleReducedMotionChange);
else reducedMotion.addListener?.(handleReducedMotionChange);
startScene();

const featuredBlogList = document.querySelector("[data-featured-blogs]");
if (featuredBlogList) {
  const featuredBlogEntries = blogs.map((entry) => {
    const article = document.createElement("article");
    article.className = "note-entry reveal";

    const copy = document.createElement("div");
    const heading = document.createElement("h3");
    const titleLink = document.createElement("a");
    titleLink.href = siteHref(entry.href);
    titleLink.textContent = entry.title;
    heading.append(titleLink);

    const summary = document.createElement("p");
    summary.textContent = entry.summary;
    copy.append(heading, summary);

    const readLink = document.createElement("a");
    readLink.className = "note-open";
    readLink.href = siteHref(entry.href);
    readLink.setAttribute("aria-label", `Read blog: ${entry.title}`);
    readLink.append(document.createTextNode("Read post "));
    const arrow = document.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";
    readLink.append(arrow);

    article.append(copy, readLink);
    return article;
  });
  featuredBlogList.replaceChildren(...featuredBlogEntries);
}

const revealItems = [...document.querySelectorAll(".reveal")];
if (reducedMotion.matches || !("IntersectionObserver" in window)) {
  revealItems.forEach((item) => item.classList.add("is-visible"));
} else {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -7% 0px", threshold: 0.08 });
  revealItems.forEach((item) => revealObserver.observe(item));
}

const dialog = document.querySelector("#field-dialog");
const dialogLabel = dialog?.querySelector("[data-dialog-label]");
const dialogTitle = dialog?.querySelector("[data-dialog-title]");
const dialogBody = dialog?.querySelector("[data-dialog-body]");
const dialogLinks = dialog?.querySelector("[data-dialog-links]");
const dialogImageWrap = dialog?.querySelector("[data-dialog-image-wrap]");
const dialogImage = dialog?.querySelector("[data-dialog-image]");
let lastTrigger = null;

function createEntryLinks(entry) {
  const links = [];
  if (entry.links?.blog) {
    const blogLink = document.createElement("a");
    blogLink.href = siteHref(entry.links.blog);
    blogLink.textContent = "Blog ↗";
    links.push(blogLink);
  }
  if (entry.links?.github) {
    const githubLink = document.createElement("a");
    githubLink.href = entry.links.github;
    githubLink.target = "_blank";
    githubLink.rel = "noreferrer";
    githubLink.textContent = "GitHub ↗";
    links.push(githubLink);
  }
  return links;
}

function openFieldNote(key, trigger) {
  const entry = entriesByKey[key];
  if (!entry || !dialog || !dialogLabel || !dialogTitle || !dialogBody) return;
  lastTrigger = trigger;
  dialogLabel.textContent = entry.label;
  dialogTitle.textContent = entry.title;
  if (dialogImageWrap && dialogImage) {
    dialogImageWrap.hidden = !entry.image;
    if (entry.image) {
      dialogImage.src = siteHref(entry.image);
      dialogImage.alt = entry.imageAlt ?? "";
    } else {
      dialogImage.removeAttribute("src");
      dialogImage.alt = "";
    }
  }
  dialogBody.replaceChildren(...entry.paragraphs.map((paragraph) => {
    const element = document.createElement("p");
    element.textContent = paragraph;
    return element;
  }));
  if (dialogLinks) {
    dialogLinks.replaceChildren(...createEntryLinks(entry));
    dialogLinks.hidden = dialogLinks.childElementCount === 0;
  }
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

document.querySelectorAll("[data-project]").forEach((trigger) => {
  trigger.addEventListener("click", () => openFieldNote(trigger.dataset.project, trigger));
});

dialog?.addEventListener("close", () => lastTrigger?.focus());

// Keep the first frame at the visitor's actual browser-restored position.
// This allows direct chapter links without an automatic jump on entry.
