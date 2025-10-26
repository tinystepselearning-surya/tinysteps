/* ===== TinySteps main JS (v5.2) ===== */
'use strict';

/* --- Global safety: reveal sections if any runtime error occurs --- */
window.addEventListener('error', () => {
  try {
    document.querySelectorAll('.slide-in, section').forEach((el) => {
      el.style.opacity = '1';
      el.style.transform = 'none';
      el.style.transition = 'none';
    });
  } catch {}
});

/* ---------- Utilities ---------- */
const isModifiedClick = (ev) =>
  ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey;

const isSameOrigin = (url) => { try { return new URL(url, location.href).origin === location.origin; } catch { return false; } };
const isHash = (href) => href && href.startsWith('#');
const hasDownload = (a) => a.hasAttribute('download');
const isFileLike = (a) => /\.[a-z0-9]{2,5}(\?.*)?$/i.test(new URL(a.href, location.href).pathname); // pdf, doc, etc.

/* ---------- Page fade-in / fade-out (internal links only) ---------- */
document.body.classList.add('fade-page');
window.addEventListener('load', () => document.body.classList.add('loaded'));

document.addEventListener('click', (ev) => {
  const a = ev.target.closest?.('a[href]');
  if (!a) return;

  const href = a.getAttribute('href') || '';
  if (
    a.target === '_blank' ||
    isHash(href) ||
    hasDownload(a) ||
    a.dataset.noFade === 'true' ||
    isModifiedClick(ev) ||
    !isSameOrigin(a.href) ||
    isFileLike(a)
  ) return;

  ev.preventDefault();
  document.body.classList.remove('loaded');
  setTimeout(() => { window.location.assign(a.href); }, 240);
});

window.addEventListener('beforeunload', () => document.body.classList.remove('loaded'));

/* ---------- Hash anchor helper (accounts for transformed scroll container) ---------- */
(() => {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const header = document.querySelector('.site-header');

  const getOffsetTop = (target) => {
    const rect = target.getBoundingClientRect();
    const headerOffset = header ? header.getBoundingClientRect().height : 0;
    return Math.max(0, rect.top + window.scrollY - headerOffset - 12);
  };

  const scrollToHash = (hash, updateHistory = false) => {
    if (!hash || hash === '#') return;
    let target;
    try { target = document.querySelector(hash); }
    catch { target = null; }
    if (!target) return;

    const top = getOffsetTop(target);
    window.scrollTo({ top, behavior: prefersReduced ? 'auto' : 'smooth' });

    if (updateHistory && window.location.hash !== hash) {
      try { history.pushState(null, '', hash); } catch {}
    }

    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    try { target.focus({ preventScroll: true }); } catch {}
  };

  document.addEventListener('click', (ev) => {
    const anchor = ev.target.closest?.('a[href^="#"]');
    if (!anchor) return;
    const hash = anchor.getAttribute('href') || '';
    if (!hash || hash === '#') return;
    let target;
    try { target = document.querySelector(hash); }
    catch { target = null; }
    if (!target) return;
    ev.preventDefault();
    scrollToHash(hash, true);
  });

  window.addEventListener('hashchange', () => {
    scrollToHash(window.location.hash, false);
  });

  if (window.location.hash) {
    window.addEventListener('load', () => {
      scrollToHash(window.location.hash, false);
    });
  }
})();

/* ---------- Footer year (FIXED: no assignment to optional chain) ---------- */
(() => {
  const y = document.getElementById('y');
  if (y) y.textContent = String(new Date().getFullYear());
})();

/* ---------- Hero background safety ---------- */
function ensureHeroBG() {
  const bg = document.querySelector('.hero-bg');
  if (!bg) return;
  const styleBG = bg.style.backgroundImage || '';
  const computedBG = (getComputedStyle(bg).backgroundImage || '');
  if (!styleBG.includes('url(') && !computedBG.includes('url(')) {
    bg.style.backgroundImage = "url('/assets/images/mainbg.jpg')";
  }
}
document.addEventListener('DOMContentLoaded', ensureHeroBG);

/* ---------- Primary nav dropdown ---------- */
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

/* ---------- Scroll effects ---------- */
(() => {
  const bg = document.querySelector('.hero-bg');
  const header = document.querySelector('.site-header');
  const heroText = document.querySelector('.hero-content');
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let rafId = 0, lastY = -1;
  function onScroll() {
    const sy = window.scrollY || 0;
    if (sy === lastY) return;
    lastY = sy;

    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      header?.classList.toggle('scrolled', sy > 20);
      if (bg && !prefersReduced) bg.style.transform = `scale(${1 + sy / 4000}) translateY(${sy * 0.15}px)`;
      if (heroText && !prefersReduced) {
        const op = Math.max(0, 1 - sy / 260);
        heroText.style.opacity = op.toFixed(2);
      }
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();

/* ---------- Intersection reveal ---------- */
(() => {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealEls = document.querySelectorAll('.slide-in, .course-card, .why-card, .courses, .why, .lead-capture');
  if (!('IntersectionObserver' in window) || prefersReduced) {
    revealEls.forEach((el) => el.classList.add('visible'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const parent = entry.target.parentElement || document.body;
      const i = Array.from(parent.children).indexOf(entry.target);
      entry.target.style.transitionDelay = (i >= 0 ? i : 0) * 90 + 'ms';
      entry.target.classList.add('visible');
      io.unobserve(entry.target);
    });
  }, { threshold: 0.2 });
  revealEls.forEach((el) => io.observe(el));
})();

// ==== Read more / less for About Us ====
(function () {
  const btn = document.querySelector('.btn-readmore');
  const body = document.getElementById(btn?.dataset.target || 'about-body');
  if (!btn || !body) return;

  const setState = (expand) => {
    body.setAttribute('data-collapsed', expand ? 'false' : 'true');
    btn.setAttribute('aria-expanded', String(expand));
    btn.textContent = expand ? 'Read less' : 'Read more';
  };

  setState(body.getAttribute('data-collapsed') === 'false');

  btn.addEventListener('click', () => {
    const isCollapsed = body.getAttribute('data-collapsed') !== 'false';
    setState(isCollapsed);
  });

  // Progressive enhancement: defaults to collapsed preview; JS toggles full text.
})();

/* ---------- Fallback typewriter if CSS disabled ---------- */
(() => {
  const h1 = document.querySelector('.hero-content h1');
  if (!h1) return;
  const cssTypingApplied = getComputedStyle(h1).borderRightStyle !== 'none';
  if (cssTypingApplied) return;
  const text = (h1.textContent || '').trim();
  h1.textContent = '';
  let i = 0;
  (function tick() {
    if (i <= text.length) {
      h1.textContent = text.slice(0, i++);
      setTimeout(tick, 34);
    }
  })();
})();

/* ---------- WhatsApp widget ---------- */
(() => {
  const widgets = document.querySelectorAll('#whatsapp-widget');
  if (widgets.length > 1) widgets.forEach((w, i) => { if (i < widgets.length - 1) w.remove(); });

  const widget = document.getElementById('whatsapp-widget');
  const closeBtn = document.getElementById('popup-close');
  const openBtn = document.getElementById('whatsapp-btn');

  if (widget && !sessionStorage.getItem('waDismissed')) setTimeout(() => widget.classList.add('show-popup'), 3000);

  function startFlashing(title = '🚀 New Message!') {
    if (startFlashing.id) return;
    let toggle = false;
    startFlashing.default ??= document.title;
    startFlashing.id = setInterval(() => {
      document.title = toggle ? title : startFlashing.default;
      toggle = !toggle;
    }, 1600);
  }
  function stopFlashing() {
    if (!startFlashing.id) return;
    clearInterval(startFlashing.id);
    startFlashing.id = null;
    if (startFlashing.default) document.title = startFlashing.default;
  }
  function maybeStartFlash() { if (document.hidden && widget?.classList.contains('show-popup')) startFlashing(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) stopFlashing(); else maybeStartFlash(); });
  setTimeout(maybeStartFlash, 3200);

  closeBtn?.addEventListener('click', () => { widget?.classList.remove('show-popup'); stopFlashing(); sessionStorage.setItem('waDismissed', '1'); });
  openBtn?.addEventListener('click', () => {
    widget?.classList.toggle('show-popup');
    widget?.classList.contains('show-popup') ? maybeStartFlash() : stopFlashing();
  });
})();

/* ---------- Smooth section entry ---------- */
(() => {
  const sections = document.querySelectorAll('section');
  sections.forEach((s) => { s.style.transition = 'opacity 1s ease, transform 1s ease'; s.style.opacity = '0'; s.style.transform = 'translateY(40px)'; });
  if (!('IntersectionObserver' in window)) { sections.forEach((s) => { s.style.opacity = '1'; s.style.transform = 'translateY(0)'; }); return; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.style.opacity = '1'; e.target.style.transform = 'translateY(0)'; io.unobserve(e.target); } });
  }, { threshold: 0.15 });
  sections.forEach((s) => io.observe(s));
})();

/* ---------- Momentum / Inertia Scroll (desktop-only) ---------- */
(() => {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;
  const narrow = window.matchMedia('(max-width: 1024px)').matches;
  const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (prefersReduced || isCoarse || narrow || iOS) return;

  const scrollContainer = document.getElementById('scroll-container');
  if (!scrollContainer) return;
  scrollContainer.style.position = 'relative';
  scrollContainer.style.zIndex = '0';
  scrollContainer.style.willChange = 'transform';

  const setBodyHeight = () => { document.body.style.height = scrollContainer.scrollHeight + 'px'; };
  const debounced = (() => { let id = 0; return (fn) => { cancelAnimationFrame(id); id = requestAnimationFrame(fn); }; })();
  const recalc = () => debounced(setBodyHeight);
  setBodyHeight();
  window.addEventListener('resize', recalc);
  window.addEventListener('load', recalc);
  new MutationObserver(recalc).observe(scrollContainer, { childList: true, subtree: true });
  document.querySelectorAll('img').forEach(img => img.addEventListener('load', recalc, { once: true }));

  let current = 0;
  const ease = 0.08;
  (function smoothScroll() {
    const target = window.scrollY;
    current += (target - current) * ease;
    scrollContainer.style.transform = `translate3d(0, ${-current}px, 0)`;
    requestAnimationFrame(smoothScroll);
  })();
})();

/* ---------- Parent testimonials carousel ---------- */
(() => {
  const modal = document.getElementById('testimonial-modal');
  if (!modal) return;

  const openButtons = document.querySelectorAll('[data-testimonial-index]');
  const closeButtons = modal.querySelectorAll('[data-close]');
  const track = modal.querySelector('.testimonial-track');
  const slides = track ? Array.from(track.querySelectorAll('.testimonial-slide')) : [];
  const dots = modal.querySelectorAll('.testimonial-dot');
  const prevBtn = modal.querySelector('[data-carousel="prev"]');
  const nextBtn = modal.querySelector('[data-carousel="next"]');
  const liveRegion = modal.querySelector('.testimonial-live');
  const content = modal.querySelector('.testimonial-modal__content');
  let current = 0;
  let lastFocus = null;

  if (!track || !slides.length) return;

  function announce(index) {
    if (!liveRegion) return;
    const name = slides[index]?.dataset?.name || `Story ${index + 1}`;
    liveRegion.textContent = `${name} (${index + 1} of ${slides.length})`;
  }

  function setSlide(index, opts = {}) {
    const total = slides.length;
    if (!total) return;
    current = (index + total) % total;
    track.style.transform = `translateX(-${current * 100}%)`;
    slides.forEach((slide, i) => slide.classList.toggle('active', i === current));
    dots.forEach((dot, i) => {
      const active = i === current;
      dot.classList.toggle('active', active);
      dot.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (prevBtn) prevBtn.disabled = total <= 1;
    if (nextBtn) nextBtn.disabled = total <= 1;
    if (!opts.silent) announce(current);
  }

  function openModal(startIndex = 0) {
    lastFocus = document.activeElement;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    modal.dataset.open = 'true';
    document.body.classList.add('modal-open');
    setSlide(startIndex, { silent: true });
    announce(current);
    requestAnimationFrame(() => content?.focus?.());
  }

  function closeModal() {
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    delete modal.dataset.open;
    document.body.classList.remove('modal-open');
    if (liveRegion) liveRegion.textContent = '';
    lastFocus?.focus?.();
  }

  openButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const index = Number.parseInt(btn.dataset.testimonialIndex || '0', 10) || 0;
      openModal(index);
    });
  });

  closeButtons.forEach((btn) => btn.addEventListener('click', closeModal));

  modal.addEventListener('click', (ev) => {
    if (ev.target instanceof HTMLElement && ev.target.hasAttribute('data-close')) {
      closeModal();
    }
  });

  prevBtn?.addEventListener('click', () => setSlide(current - 1));
  nextBtn?.addEventListener('click', () => setSlide(current + 1));

  dots.forEach((dot) => {
    dot.addEventListener('click', () => {
      const index = Number.parseInt(dot.dataset.slide || '0', 10) || 0;
      setSlide(index);
    });
  });

  document.addEventListener('keydown', (ev) => {
    if (!modal.dataset.open) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeModal();
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      setSlide(current - 1);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      setSlide(current + 1);
    }
  });
})();

/* ======================= Lead form handler ======================= */
(() => {
  const form = document.getElementById('leadForm');
  if (!form) return;
  const nameEl = document.getElementById('leadName');
  const ageEl = document.getElementById('leadAge');
  const emailEl = document.getElementById('leadEmail');
  const phoneEl = document.getElementById('leadPhone');
  const submitBtn = document.getElementById('leadSubmit');
  const msgEl = document.getElementById('leadMsg');

  const setMsg = (t) => { if (msgEl) msgEl.textContent = t || ''; };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = (nameEl?.value || '').trim();
    const age = (ageEl?.value || '').trim();
    const email = (emailEl?.value || '').trim();
    const phone = (phoneEl?.value || '').trim();
    if (!name || !age || !email || !phone) { setMsg('Please fill all the fields.'); return; }

    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Sending…'; }
    setMsg('Opening WhatsApp…');

    const enc = (s) => encodeURIComponent(s);
    const text = [
      'Hello TinySteps!',
      'I’d like to book a free trial.',
      '',
      `Parent: ${name}`,
      `Child Age: ${age}`,
      `Email: ${email}`,
      `Phone: ${phone}`
    ].map(enc).join('%0A');

    // Unified WA number (+91 9666095553)
    const waUrl = `https://wa.me/919666095553?text=${text}`;
    const w = window.open(waUrl, '_blank', 'noopener'); if (!w) window.location.href = waUrl;

    setMsg('Thanks! We opened WhatsApp with your details.');
    form.reset();
    setTimeout(() => { if (submitBtn) submitBtn.textContent = 'Book a Free Trial'; }, 900);
    if (submitBtn) submitBtn.disabled = false;
  });
})();

/* =================== Auth button (+ dropdown menu) =================== */
(() => {
  const authBtn = document.getElementById('authBtn');
  if (!authBtn) return;
  authBtn.setAttribute('data-no-fade', 'true');

  // Build a tiny dropdown next to the button
  const menu = document.createElement('div');
  menu.id = 'authMenu';
  menu.className = 'auth-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-labelledby', 'authBtn');
  authBtn.insertAdjacentElement('afterend', menu);

  const btn = (label, id) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'auth-menu-item';
    b.textContent = label;
    b.id = id;
    b.setAttribute('role', 'menuitem');
    b.setAttribute('tabindex', '-1');
    b.dataset.noFade = 'true';
    return b;
  };

  const items = {
    portal: btn('Go to my portal', 'authGoPortal'),
    profile: btn('Profile', 'authProfile'),
    signout: btn('Sign out', 'authSignOut')
  };
  menu.append(items.portal, items.profile, items.signout);

  // open/close helpers
  let open = false;
  function openMenu() {
    if (open) return;
    open = true;
    menu.hidden = false;
    authBtn.setAttribute('aria-expanded', 'true');
    items.portal.focus();
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onMenuKey);
  }
  function closeMenu(focusBtn = true) {
    if (!open) return;
    open = false;
    menu.hidden = true;
    authBtn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', onDocClick, true);
    document.removeEventListener('keydown', onMenuKey);
    if (focusBtn) authBtn.focus();
  }
  function onDocClick(e) {
    if (e.target === authBtn || menu.contains(e.target)) return;
    closeMenu(false);
  }
  function onMenuKey(e) {
    const list = Array.from(menu.querySelectorAll('.auth-menu-item'));
    const idx = list.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); (list[idx + 1] || list[0]).focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (list[idx - 1] || list[list.length - 1]).focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
  }

  // Lazy-load Firebase; wire actions
  (async () => {
    try {
      const [{ initializeApp, getApps }, { getAuth, onAuthStateChanged, signOut, getIdTokenResult }] =
        await Promise.all([
          import('https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js'),
          import('https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js'),
        ]);

      const firebaseConfig = {
        apiKey: "AIzaSyBxLOnu1Se8w8bDzh4LytpFN6JLUh1CCTs",
        authDomain: "tinystepselearning-surya.firebaseapp.com",
        projectId: "tinystepselearning-surya"
      };
      if (!getApps().length) initializeApp(firebaseConfig);
      const auth = getAuth();

      const roleDefaultPath = (role) => {
        switch (role) {
          case 'teacher': return '/roles/teacher/';
          case 'rm': return '/roles/rm/';
          case 'parent': return '/roles/parent/';
          case 'admin': return '/admin/';
          default: return '/roles/parent/';
        }
      };

      const setSignedOut = () => {
        authBtn.textContent = 'Sign in';
        authBtn.title = 'Sign in to continue';
        authBtn.onclick = () => { window.location.href = '/auth.html'; };
        menu.hidden = true;
      };

      const setSignedIn = (user, role) => {
        const label = user?.displayName || (user?.email ? user.email.split('@')[0] : 'Account');
        authBtn.textContent = label;
        authBtn.title = 'Account menu';
        authBtn.setAttribute('aria-haspopup', 'menu');
        authBtn.setAttribute('aria-expanded', 'false');
        authBtn.onclick = (e) => {
          e.preventDefault();
          open ? closeMenu() : openMenu();
        };

        // Actions
        items.portal.onclick = () => { window.location.href = roleDefaultPath(role); };
        items.profile.onclick = () => { window.location.href = '/roles/parent/'; };
        items.signout.onclick = async () => {
          items.signout.disabled = true;
          try { await signOut(auth); window.location.reload(); }
          catch { items.signout.disabled = false; }
        };
      };

      onAuthStateChanged(auth, async (user) => {
        if (!user) { setSignedOut(); return; }
        try {
          const { claims } = await getIdTokenResult(user, true);
          setSignedIn(user, claims?.role || null);
        } catch {
          setSignedIn(user, null);
        }
      });

    } catch (e) {
      console.warn('Auth init failed (non-blocking):', e);
      authBtn.textContent = 'Sign in';
      authBtn.onclick = () => { window.location.href = '/auth.html'; };
    }
  })();
})();
