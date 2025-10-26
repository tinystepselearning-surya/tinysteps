(() => {
  const card   = document.getElementById('aboutCard');
  const toggle = document.getElementById('aboutToggle');
  const more   = document.getElementById('aboutMore');

  if(!card || !toggle || !more) return;

  // initial collapsed text height calc (optional – ensures smooth first open)
  const calcMax = () => {
    if (card.classList.contains('is-open')) return;
    // temporarily open to measure
    more.style.maxHeight = 'none';
    const h = more.scrollHeight;
    more.style.maxHeight = null;
    // store for future if you want dynamic; current CSS uses a big max-height
    return h;
  };
  calcMax();

  toggle.addEventListener('click', () => {
    const open = card.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Read less' : 'Read more';
  });

  // subtle attention pulse after 1.5s
  const pulseOnce = () => {
    toggle.animate(
      [{ transform:'scale(1)' }, { transform:'scale(1.04)' }, { transform:'scale(1)' }],
      { duration: 600, easing: 'ease', iterations: 1, delay: 1500 }
    );
  };
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    pulseOnce();
  }
})();
