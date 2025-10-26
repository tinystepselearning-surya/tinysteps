(function () {
  function copyToClipboard(targetSelector, button) {
    var target = document.querySelector(targetSelector);
    if (!target) {
      return;
    }

    var text = target.textContent.trim();
    if (!navigator.clipboard) {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'absolute';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        showFeedback(button, true);
      } catch (err) {
        showFeedback(button, false);
      }
      document.body.removeChild(textarea);
      return;
    }

    navigator.clipboard.writeText(text).then(function () {
      showFeedback(button, true);
    }).catch(function () {
      showFeedback(button, false);
    });
  }

  function showFeedback(button, success) {
    if (!button) {
      return;
    }

    var original = button.textContent;
    button.dataset.originalText = original;
    button.disabled = true;
    button.textContent = success ? 'Copied!' : 'Copy failed';
    button.classList.toggle('error', !success);

    window.setTimeout(function () {
      button.disabled = false;
      button.textContent = button.dataset.originalText || original;
      button.classList.remove('error');
    }, 2000);
  }

  function onClick(event) {
    var button = event.target.closest('button[data-copy]');
    if (!button) {
      return;
    }

    var selector = button.getAttribute('data-copy');
    copyToClipboard(selector, button);
  }

  document.addEventListener('click', onClick);
})();
