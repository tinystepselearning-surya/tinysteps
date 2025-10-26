(function () {
  function ready(fn) {
    if (document.readyState !== "loading") {
      fn();
    } else {
      document.addEventListener("DOMContentLoaded", fn, { once: true });
    }
  }

  function copyText(targetSelector, button) {
    var target = document.querySelector(targetSelector);
    if (!target) {
      return;
    }

    var text = target.textContent.trim();
    if (!text) {
      return;
    }

    function showCopied() {
      button.classList.add("copied");
      button.textContent = "Copied!";
      setTimeout(function () {
        button.classList.remove("copied");
        button.textContent = button.dataset.originalLabel;
      }, 1800);
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(showCopied).catch(function () {
        fallbackCopy(text, showCopied);
      });
    } else {
      fallbackCopy(text, showCopied);
    }
  }

  function fallbackCopy(text, onSuccess) {
    var textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-999px";
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand("copy");
      onSuccess();
    } catch (err) {
      console.error("Copy failed", err);
    }
    document.body.removeChild(textarea);
  }

  ready(function () {
    var buttons = document.querySelectorAll("[data-copy]");
    buttons.forEach(function (button) {
      button.dataset.originalLabel = button.textContent;
      button.addEventListener("click", function () {
        copyText(button.getAttribute("data-copy"), button);
      });
    });
  });
})();
