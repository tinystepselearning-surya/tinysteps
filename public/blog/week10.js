const buttons = document.querySelectorAll('[data-copy]');

async function copyContent(target) {
  const el = document.querySelector(target);
  if (!el) return;
  const text = el.innerText.trim();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopy(text);
    }
    showStatus(el, 'Copied!');
  } catch (err) {
    console.error('Copy failed', err);
    showStatus(el, 'Copy failed');
  }
}

function fallbackCopy(text) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'absolute';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

function showStatus(reference, message) {
  const status = document.createElement('span');
  status.className = 'copy-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = message;
  reference.insertAdjacentElement('afterend', status);
  setTimeout(() => {
    status.remove();
  }, 2000);
}

buttons.forEach((button) => {
  button.addEventListener('click', () => {
    const target = button.getAttribute('data-copy');
    copyContent(target);
  });
});

// Soft fade-in for sections as readers scroll
(() => {
  const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduceMotionQuery.matches) {
    document.querySelectorAll('.reveal').forEach((el) => {
      el.classList.add('is-visible');
    });
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, {
    threshold: 0.2,
    rootMargin: '0px 0px -10% 0px'
  });

  document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));
})();
