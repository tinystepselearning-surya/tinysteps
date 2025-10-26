// Tiny Steps — sticky header shadow on scroll
(() => {
  const header = document.querySelector('.site-header');
  if (!header) return;

  const toggle = () => {
    if (window.scrollY > 2) {
      header.classList.add('is-scrolled');
    } else {
      header.classList.remove('is-scrolled');
    }
  };

  // Run once on load in case page opens mid-scroll
  toggle();

  // Listen for scroll & instant nav jumps
  window.addEventListener('scroll', toggle, { passive: true });
  window.addEventListener('resize', toggle);
  window.addEventListener('orientationchange', toggle);
})();
