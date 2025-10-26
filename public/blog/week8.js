(function () {
  "use strict";

  const announcer = document.createElement("div");
  announcer.className = "sr-only";
  announcer.setAttribute("aria-live", "polite");
  announcer.setAttribute("role", "status");
  document.addEventListener("DOMContentLoaded", () => {
    document.body.appendChild(announcer);
  });

  function announce(message) {
    announcer.textContent = "";
    window.requestAnimationFrame(() => {
      announcer.textContent = message;
    });
  }

  async function copyText(text) {
    if (!text) {
      throw new Error("Nothing to copy");
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "absolute";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const successful = document.execCommand("copy");
    document.body.removeChild(textarea);

    if (!successful) {
      throw new Error("Copy command unsuccessful");
    }
  }

  function handleCopyClick(event) {
    const button = event.currentTarget;
    const selector = button.getAttribute("data-copy");
    const target = selector ? document.querySelector(selector) : null;

    if (!target) {
      button.classList.add("error");
      button.textContent = "Not found";
      announce("Copy failed: text not found");
      window.setTimeout(() => {
        button.classList.remove("error");
        button.textContent = button.dataset.originalLabel || "Copy";
      }, 2000);
      return;
    }

    const text = target.textContent.trim();

    copyText(text)
      .then(() => {
        button.classList.remove("error");
        button.classList.add("copied");
        button.textContent = "Copied!";
        announce("Copied to clipboard");
        window.setTimeout(() => {
          button.classList.remove("copied");
          button.textContent = button.dataset.originalLabel || "Copy";
        }, 2000);
      })
      .catch(() => {
        button.classList.remove("copied");
        button.classList.add("error");
        button.textContent = "Copy failed";
        announce("Copy failed");
        window.setTimeout(() => {
          button.classList.remove("error");
          button.textContent = button.dataset.originalLabel || "Copy";
        }, 2500);
      });
  }

  document.addEventListener("DOMContentLoaded", () => {
    const buttons = document.querySelectorAll("button[data-copy]");
    buttons.forEach((button) => {
      button.dataset.originalLabel = button.textContent.trim();
      button.addEventListener("click", handleCopyClick);
    });
  });
})();
