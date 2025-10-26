const buttons = document.querySelectorAll('button[data-copy]');

async function handleCopy(event) {
  const button = event.currentTarget;
  const selector = button.getAttribute('data-copy');
  if (!selector) return;

  const target = document.querySelector(selector);
  if (!target) return;

  const text = target.textContent.trim();
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text);
    button.classList.add('copied');
    const original = button.textContent;
    button.textContent = 'Copied!';
    setTimeout(() => {
      button.classList.remove('copied');
      button.textContent = original;
    }, 1600);
  } catch (error) {
    console.error('Copy failed', error);
    button.textContent = 'Copy not supported';
    button.disabled = true;
  }
}

buttons.forEach((button) => button.addEventListener('click', handleCopy));
