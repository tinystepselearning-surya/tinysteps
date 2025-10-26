(function () {
  const buttons = document.querySelectorAll('[data-copy]');
  if (!buttons.length || !navigator.clipboard) return;

  const feedbackClass = 'copied';

  buttons.forEach((button) => {
    button.addEventListener('click', async () => {
      const selector = button.getAttribute('data-copy');
      if (!selector) return;
      const target = document.querySelector(selector);
      if (!target) return;

      try {
        await navigator.clipboard.writeText(target.textContent.trim());
        showFeedback(button);
      } catch (err) {
        console.error('Clipboard copy failed', err);
      }
    });
  });

  function showFeedback(button) {
    button.classList.add(feedbackClass);
    const originalText = button.textContent;
    button.textContent = 'Copied!';
    setTimeout(() => {
      button.classList.remove(feedbackClass);
      button.textContent = originalText;
    }, 1400);
  }
})();
