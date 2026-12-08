// The one HTML text input, shared by castle conversations and table
// statements. ask() shows it and resolves with the text on Enter, or null
// on Escape when the answer is optional.

const row = document.getElementById("chat-input-row");
const el = document.getElementById("chat-input");
let current = null;

el.addEventListener("keydown", (ev) => {
  if (!current) return;
  if (ev.key === "Enter") {
    ev.preventDefault();
    const text = el.value.trim();
    if (!text && current.required) return;
    finish(text);
  } else if (ev.key === "Escape") {
    ev.preventDefault();
    if (!current.required) finish(null);
  }
});

function finish(value) {
  const { resolve, scene } = current;
  current = null;
  row.classList.remove("active");
  el.disabled = true;
  el.blur();
  if (scene) scene.input.keyboard.enableGlobalCapture();
  resolve(value);
}

export function ask(scene, { placeholder = "", required = false, value = "" } = {}) {
  if (current) finish(null);
  return new Promise((resolve) => {
    current = { resolve, scene, required };
    el.placeholder = placeholder;
    el.value = value;
    el.disabled = false;
    row.classList.add("active");
    if (scene) scene.input.keyboard.disableGlobalCapture();
    setTimeout(() => el.focus(), 30);
  });
}

export function isTyping() {
  return document.activeElement === el;
}

export function cancel() {
  if (current) finish(null);
}
