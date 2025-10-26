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

// Accessible dropdown for the shared nav
(() => {
  const dropdowns = Array.from(document.querySelectorAll('.nav-dropdown'));
  if (!dropdowns.length) return;
  if (window.__tinystepsNavDropdownInit) return;
  window.__tinystepsNavDropdownInit = true;

  const closeAll = (except = null) => {
    dropdowns.forEach((dropdown) => {
      if (dropdown === except) return;
      dropdown.classList.remove('open');
      const toggle = dropdown.querySelector('.nav-dropdown-toggle');
      const menu = dropdown.querySelector('.nav-dropdown-menu');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
      if (menu) menu.setAttribute('aria-hidden', 'true');
    });
  };

  dropdowns.forEach((dropdown) => {
    const toggle = dropdown.querySelector('.nav-dropdown-toggle');
    const menu = dropdown.querySelector('.nav-dropdown-menu');
    if (!toggle || !menu) return;

    toggle.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-hidden', 'true');

    toggle.addEventListener('click', (ev) => {
      ev.preventDefault();
      const isOpen = !dropdown.classList.contains('open');
      closeAll(isOpen ? dropdown : null);
      dropdown.classList.toggle('open', isOpen);
      toggle.setAttribute('aria-expanded', String(isOpen));
      menu.setAttribute('aria-hidden', String(!isOpen));
      if (isOpen) {
        const first = menu.querySelector('a');
        if (first && typeof first.focus === 'function') {
          try { first.focus({ preventScroll: true }); }
          catch { first.focus(); }
        }
      }
    });

    dropdown.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        closeAll();
        try { toggle.focus({ preventScroll: true }); }
        catch { toggle.focus(); }
      }
    });
  });

  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.nav-dropdown')) closeAll();
  });
})();
