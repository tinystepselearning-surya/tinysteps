(function () {
  const buttons = document.querySelectorAll('[data-copy]');
  const toast = createToast();

  buttons.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const selector = btn.getAttribute('data-copy');
      const target = selector ? document.querySelector(selector) : null;
      if (!target) {
        return;
      }

      try {
        await navigator.clipboard.writeText(target.textContent.trim());
        showToast(`${btn.textContent.trim()} copied!`);
      } catch (error) {
        console.error('Copy failed', error);
        showToast('Copy not supported on this device.', true);
      }
    });
  });

  function createToast() {
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
    return el;
  }

  let hideTimer;
  function showToast(message, isError = false) {
    toast.textContent = message;
    toast.style.background = isError ? '#b91c1c' : '#111827';
    toast.classList.add('show');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }
})();
