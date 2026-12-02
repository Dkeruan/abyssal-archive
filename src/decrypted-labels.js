const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const labels = [...document.querySelectorAll(".artifact-label")];
const glyphs = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<>/+=~*";
const measuredText = document.createElement("canvas").getContext("2d");

function createStableSlots(label, text) {
  if (!measuredText) return null;

  const style = window.getComputedStyle(label);
  measuredText.font = style.font;
  const letterSpacing = Number.parseFloat(style.letterSpacing) || 0;
  const slots = [];
  const fragment = document.createDocumentFragment();

  for (const character of Array.from(text)) {
    const slot = document.createElement("span");
    const width = measuredText.measureText(character === " " ? "\u00a0" : character).width + letterSpacing;
    slot.style.display = "inline-block";
    slot.style.width = `${Math.max(0, width)}px`;
    slot.style.letterSpacing = "0";
    slot.style.textAlign = "center";
    slot.textContent = character === " " ? "\u00a0" : character;
    fragment.append(slot);
    slots.push(slot);
  }

  label.replaceChildren(fragment);
  return slots;
}

function revealOnce(label) {
  if (reducedMotion.matches || label.dataset.decrypted) return;

  const original = label.textContent;
  const characters = Array.from(original);
  if (!characters.some((character) => character !== " ")) return;

  const slots = createStableSlots(label, original);
  if (!slots) return;

  label.dataset.decrypted = "running";
  let startedAt = 0;
  let lastFrame = 0;
  const interval = 34;
  const duration = Math.max(420, Math.min(760, characters.length * 22));

  const finish = () => {
    slots.forEach((slot, index) => {
      slot.textContent = characters[index] === " " ? "\u00a0" : characters[index];
    });
    label.dataset.decrypted = "true";
  };

  const step = (now) => {
    if (reducedMotion.matches) {
      finish();
      return;
    }
    if (!startedAt) startedAt = now;
    if (now - lastFrame >= interval || now - startedAt >= duration) {
      lastFrame = now;
      const progress = Math.min(1, (now - startedAt) / duration);
      const settled = Math.floor(progress * characters.length);

      slots.forEach((slot, index) => {
        const character = characters[index];
        if (character === " ") {
          slot.textContent = "\u00a0";
        } else if (index < settled || progress >= 1) {
          slot.textContent = character;
        } else {
          slot.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
        }
      });

      if (progress >= 1) {
        label.dataset.decrypted = "true";
        return;
      }
    }
    requestAnimationFrame(step);
  };

  requestAnimationFrame(step);
}

function captionIsVisible(label) {
  const caption = label.closest(".artifact-caption");
  if (!caption) return false;
  const style = window.getComputedStyle(caption);
  return style.visibility !== "hidden" && Number.parseFloat(style.opacity) > 0.05;
}

if (!reducedMotion.matches) {
  const observer = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const label = entry.target.querySelector(".artifact-label");
          if (label && captionIsVisible(label)) {
            revealOnce(label);
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.55 })
    : null;

  labels.forEach((label) => {
    const trigger = label.closest(".artifact-trigger");
    if (!trigger) return;

    if (observer) observer.observe(trigger);
    const reveal = () => {
      revealOnce(label);
      observer?.unobserve(trigger);
    };
    trigger.addEventListener("pointerenter", reveal, { once: true });
    trigger.addEventListener("focusin", reveal, { once: true });
  });
}
