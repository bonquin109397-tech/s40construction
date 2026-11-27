const firebaseConfig = {
  apiKey: "AIzaSyCUl7lkRpD4EvOt7MXf-M1H2yvnezlYi2U",
  authDomain: "markkeneth-b741d.firebaseapp.com",
  databaseURL: "https://markkeneth-b741d-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "markkeneth-b741d",
  storageBucket: "markkeneth-b741d.firebasestorage.app",
  messagingSenderId: "1052351561410",
  appId: "1:1052351561410:web:c471dcd2aa88a39027455b"
};

const isFirebaseConfigured = () => {
  const hasValue = value => typeof value === 'string' && value && !value.includes('YOUR_');
  return hasValue(firebaseConfig.apiKey) && hasValue(firebaseConfig.databaseURL) && hasValue(firebaseConfig.projectId);
};

let firebaseDatabase = null;
let firebaseReady = false;

const notificationConfig = {
  adminEmail: 'enquiry.s40@gmail.com',
  emailJs: {
    publicKey: 'U8Kgit29HfmPPGYl3',
    serviceId: 'service_szerwvs',
    adminTemplateId: 'template_6ykz0n2',
    userTemplateId: 'template_38a8oj5'
  }
};

const extractEmailsFromText = (value) => {
  if (!value || typeof value !== 'string') return [];
  const matches = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  return matches.map(email => email.trim().toLowerCase());
};

const getAdminRecipients = (payload) => {
  const configured = extractEmailsFromText(notificationConfig.adminEmail);
  const unique = Array.from(new Set(configured.map(sanitizeEmailAddress).filter(isValidEmailFormat)));
  return unique.length ? unique : ['enquiry.s40@gmail.com'];
};

let emailJsReady = false;

const isEmailJsConfigured = () => {
  const cfg = notificationConfig.emailJs;
  const hasValue = value => typeof value === 'string' && value && !value.includes('YOUR_EMAILJS_');
  return hasValue(cfg.publicKey) && hasValue(cfg.serviceId) && hasValue(cfg.adminTemplateId) && hasValue(cfg.userTemplateId);
};

const initEmailJs = () => {
  if (!window.emailjs) {
    throw new Error('EmailJS SDK not loaded.');
  }
  if (!isEmailJsConfigured()) {
    throw new Error('EmailJS credentials are not configured in assets/js/main.js');
  }
  if (!emailJsReady) {
    window.emailjs.init({ publicKey: notificationConfig.emailJs.publicKey });
    emailJsReady = true;
  }
};

const isValidEmailFormat = (email) => {
  if (!email || typeof email !== 'string') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
};

const sanitizeEmailAddress = (value) => {
  if (!value || typeof value !== 'string') return '';
  return value.trim().replace(/[<>\s]/g, '').toLowerCase();
};

const verifyEmailDomainHasMx = async (email) => {
  const domain = (email.split('@')[1] || '').toLowerCase();
  if (!domain) return false;

  try {
    const response = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=MX`);
    if (!response.ok) return false;
    const data = await response.json();
    return Array.isArray(data?.Answer) && data.Answer.some(record => Number(record.type) === 15);
  } catch {
    return false;
  }
};

const validateRecipientEmail = async (email) => {
  const normalized = (email || '').trim().toLowerCase();
  if (!isValidEmailFormat(normalized)) {
    return { ok: false, reason: 'invalid-format' };
  }

  const hasMx = await verifyEmailDomainHasMx(normalized);
  if (!hasMx) {
    return { ok: false, reason: 'mx-not-found' };
  }

  return { ok: true, email: normalized };
};

const getErrorText = (error) => {
  if (!error) return 'Unknown error';
  if (typeof error === 'string') return error;
  if (typeof error.text === 'string' && error.text) return error.text;
  if (typeof error.message === 'string' && error.message) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
};

const sendNotificationEmails = async (payload) => {
  initEmailJs();

  const serviceId = notificationConfig.emailJs.serviceId;
  const adminTemplateId = notificationConfig.emailJs.adminTemplateId;
  const userTemplateId = notificationConfig.emailJs.userTemplateId;

  const adminRecipients = getAdminRecipients(payload);

  const adminEmailJobs = adminRecipients.map((recipient) => {
    const safeRecipient = sanitizeEmailAddress(recipient);
    const adminParams = {
      to_email: safeRecipient,
      to: safeRecipient,
      toEmail: safeRecipient,
      recipient_email: safeRecipient,
      email_subject: 'New message',
      from_name: payload.name || 'Client',
      from_email: payload.email,
      from_phone: payload.phone || 'N/A',
      inquiry_subject: payload.subject || 'New inquiry',
      message: payload.message || 'No message content provided.',
      sent_at: payload.sentAt,
      name: payload.name || 'Client',
      email: payload.email,
      phone: payload.phone || 'N/A',
      title: payload.subject || 'New inquiry',
      time: payload.sentAt
    };

    return window.emailjs.send(serviceId, adminTemplateId, adminParams);
  });

  const userParams = {
    to_email: payload.email,
    to: payload.email,
    toEmail: payload.email,
    recipient_email: payload.email,
    to_name: payload.name || 'Client',
    email_subject: 'Admin received your message',
    confirmation_message: 'Admin received your message. Wait for their response.',
    admin_email: adminRecipients.join(', '),
    name: payload.name || 'Client',
    email: payload.email,
    title: payload.subject || 'New inquiry',
    time: payload.sentAt
  };

  const adminResults = await Promise.allSettled(adminEmailJobs);
  const adminSentCount = adminResults.filter(result => result.status === 'fulfilled').length;
  if (adminSentCount === 0) {
    const adminReasons = adminResults
      .filter(result => result.status === 'rejected')
      .map(result => getErrorText(result.reason));
    throw new Error(`Admin email notification failed: ${adminReasons.join(' | ') || 'Unknown EmailJS error'}`);
  }

  let userWarning = '';
  try {
    await window.emailjs.send(serviceId, userTemplateId, userParams);
  } catch (error) {
    userWarning = getErrorText(error);
    console.warn('User confirmation email failed:', error);
  }

  return {
    adminSentCount,
    adminTotal: adminRecipients.length,
    userWarning
  };
};

const initFirebase = () => {
  if (!isFirebaseConfigured() || firebaseReady || !window.firebase) return false;
  try {
    if (!window.firebase.apps.length) {
      window.firebase.initializeApp(firebaseConfig);
    }
    firebaseDatabase = window.firebase.database();
    window.firebaseDatabase = firebaseDatabase;
    firebaseReady = true;
    return true;
  } catch (error) {
    console.warn('Firebase initialization failed', error);
    return false;
  }
};

const getStoredMessages = () => {
  try {
    return JSON.parse(localStorage.getItem('s40-client-messages') || '[]');
  } catch (error) {
    return [];
  }
};

const saveStoredMessages = (messages) => {
  localStorage.setItem('s40-client-messages', JSON.stringify(messages));
  window.dispatchEvent(new CustomEvent('s40:messages-updated', { detail: messages[0] || null }));
};

const saveMessageToSharedInbox = async (payload) => {
  console.log('saveMessageToSharedInbox called with payload:', payload.id);
  if (!initFirebase()) {
    const error = new Error('Unable to connect to the inquiry database.');
    error.code = 'database-unavailable';
    throw error;
  }

  console.log('Firebase initialized, pushing to database...');
  try {
    const ref = await firebaseDatabase.ref('messages').push(payload);
    console.log('Message pushed to Firebase with key:', ref.key);
    payload.fbKey = ref.key;
  } catch (cause) {
    console.warn('Unable to save message to Firebase', cause);
    const error = new Error('Unable to save the inquiry to the database.');
    error.code = 'database-write-failed';
    error.cause = cause;
    throw error;
  }

  try {
    const existing = getStoredMessages();
    existing.unshift(payload);
    saveStoredMessages(existing);
    console.log('Message saved to localStorage with Firebase key');
  } catch (error) {
    console.warn('Inquiry saved to Firebase but local cache update failed', error);
  }

  return payload.fbKey;
};

const loadMessagesFromSharedInbox = async (callback) => {
  const localMessages = getStoredMessages();
  if (callback) callback(localMessages);

  if (!initFirebase()) return;

  try {
    const snapshot = await firebaseDatabase.ref('messages').orderByChild('sentAt').once('value');
    const remoteMessages = [];
    snapshot.forEach(child => {
      remoteMessages.push({ id: child.key, fbKey: child.key, ...child.val() });
    });
    remoteMessages.sort((a, b) => new Date(b.sentAt || 0) - new Date(a.sentAt || 0));

    if (remoteMessages.length) {
      saveStoredMessages(remoteMessages);
      if (callback) callback(remoteMessages);
    }
  } catch (error) {
    console.warn('Unable to load messages from Firebase', error);
  }
};

// Export to window for use in other pages
window.saveMessageToSharedInbox = saveMessageToSharedInbox;
window.loadMessagesFromSharedInbox = loadMessagesFromSharedInbox;
window.initFirebase = initFirebase;

const showFloatingNotice = (message, timeout = 3000) => {
  let notice = document.querySelector('.contact-success-notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.className = 'contact-success-notice';
    document.body.insertBefore(notice, document.body.firstChild);
  }

  notice.innerHTML = `<i class="fa-solid fa-check-circle" style="margin-right: .6rem;"></i>${message}`;
  notice.classList.remove('show');
  requestAnimationFrame(() => notice.classList.add('show'));

  window.clearTimeout(window.contactNoticeTimeout);
  window.contactNoticeTimeout = window.setTimeout(() => {
    notice.classList.remove('show');
    window.setTimeout(() => {
      notice.remove();
    }, 250);
  }, timeout);
};

const setPendingNotice = (message) => {
  try {
    sessionStorage.setItem('s40-contact-success', message);
  } catch (error) {
    console.warn('Unable to store notice', error);
  }
};

const consumePendingNotice = () => {
  try {
    const message = sessionStorage.getItem('s40-contact-success');
    sessionStorage.removeItem('s40-contact-success');
    return message || '';
  } catch (error) {
    console.warn('Unable to read notice', error);
    return '';
  }
};

window.addEventListener('DOMContentLoaded', () => {
  const labelLightboxCloseButton = (lightbox) => {
    lightbox.on('open', () => {
      const closeButton = document.querySelector('.glightbox-container .gclose');
      closeButton?.setAttribute('aria-label', 'Back to page');
      closeButton?.setAttribute('title', 'Back to page');
      closeButton?.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        lightbox.close();
      }, { capture: true, once: true });
    });
  };

  const expandLightboxImages = () => {
    document.querySelectorAll('.glightbox-container .gslide-image img').forEach((image) => {
      image.style.width = 'auto';
      image.style.maxWidth = '96vw';
      image.style.maxHeight = '92vh';
      image.style.height = 'auto';
      image.style.objectFit = 'contain';
    });
  };

  if (window.GLightbox && document.querySelector('.water-lightbox')) {
    const projectLightbox = new GLightbox({
      selector: '.water-lightbox',
      touchNavigation: true,
      loop: true,
      closeButton: true,
      openEffect: 'none',
      closeEffect: 'none',
      slideEffect: 'slide'
    });
    labelLightboxCloseButton(projectLightbox);

    document.addEventListener('click', (event) => {
      if (!event.target.closest('.water-lightbox, .gallery-card')) return;

      const startTime = Date.now();
      const intervalId = window.setInterval(() => {
        expandLightboxImages();
        if (!document.querySelector('.glightbox-container') || Date.now() - startTime > 2000) {
          window.clearInterval(intervalId);
        }
      }, 50);
    }, true);
  }

  const loadingScreen = document.querySelector('.loading-screen');
  if (loadingScreen) {
    window.addEventListener('load', () => {
      loadingScreen.classList.add('hidden');
      document.body.classList.add('loaded');
    });
  }

  const navbar = document.querySelector('.navbar');
  const navLinks = [...document.querySelectorAll('.navbar-nav a')];
  const currentPage = (window.location.pathname.split('/').pop() || '').replace(/\/$/, '').replace(/\.html$/, '');

  const normalizePage = (value) => {
    if (!value) return '';
    if (value === '/') return '';
    return value.replace(/^\//, '').replace(/\.html$/, '').replace(/\/$/, '').split('?')[0].split('#')[0];
  };

  const setActiveNav = () => {
    const normalizedCurrent = normalizePage(currentPage);
    navLinks.forEach(link => {
      const href = link.getAttribute('href') || '';
      const normalizedHref = normalizePage(href);
      link.classList.toggle('active', normalizedHref === normalizedCurrent);
    });
  };

  const closeMenu = () => {
    const toggle = document.querySelector('.navbar-toggler');
    const nav = document.querySelector('.navbar-nav');
    nav?.classList.remove('open');
    document.body.classList.remove('menu-open');
    toggle?.setAttribute('aria-expanded', 'false');
    if (toggle) {
      const icon = toggle.querySelector('i');
      icon?.classList.remove('fa-xmark');
      icon?.classList.add('fa-bars');
    }
  };

  const openMenu = () => {
    const toggle = document.querySelector('.navbar-toggler');
    const nav = document.querySelector('.navbar-nav');
    nav?.classList.add('open');
    document.body.classList.add('menu-open');
    toggle?.setAttribute('aria-expanded', 'true');
    if (toggle) {
      const icon = toggle.querySelector('i');
      icon?.classList.remove('fa-bars');
      icon?.classList.add('fa-xmark');
    }
  };

  setActiveNav();

  const updateNavbar = () => {
    if (window.scrollY > 40) navbar?.classList.add('scrolled'); else navbar?.classList.remove('scrolled');
  };
  updateNavbar();
  window.addEventListener('scroll', updateNavbar, { passive: true });

  const toggle = document.querySelector('.navbar-toggler');
  const nav = document.querySelector('.navbar-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', e => {
      e.stopPropagation();
      nav.classList.contains('open') ? closeMenu() : openMenu();
    });

    navLinks.forEach(link => {
      link.addEventListener('click', e => {
        const href = link.getAttribute('href') || '';
        if (!href || href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('#')) {
          closeMenu();
          return;
        }
        e.preventDefault();
        document.body.classList.add('page-transitioning');
        closeMenu();
        setTimeout(() => {
          window.location.href = href;
        }, 180);
      });
    });

    document.addEventListener('click', e => {
      if (!nav.contains(e.target) && !toggle.contains(e.target)) closeMenu();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeMenu();
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 992) closeMenu();
    });
  }

  document.body.classList.add('page-ready');

  const heroVideo = document.querySelector('.hero-video');
  if (heroVideo) {
    const tryPlayHeroVideo = () => {
      const playAttempt = heroVideo.play();
      if (playAttempt && typeof playAttempt.catch === 'function') {
        playAttempt.catch(() => {
          // Some browsers block autoplay until the first user interaction.
        });
      }
    };

    heroVideo.muted = true;
    heroVideo.autoplay = true;
    heroVideo.loop = true;
    heroVideo.playsInline = true;
    heroVideo.setAttribute('muted', '');
    heroVideo.setAttribute('autoplay', '');
    heroVideo.setAttribute('loop', '');
    heroVideo.setAttribute('playsinline', '');

    tryPlayHeroVideo();
    heroVideo.addEventListener('canplay', tryPlayHeroVideo);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) tryPlayHeroVideo();
    });

    const unlockAutoplay = () => {
      tryPlayHeroVideo();
      window.removeEventListener('pointerdown', unlockAutoplay);
      window.removeEventListener('touchstart', unlockAutoplay);
      window.removeEventListener('keydown', unlockAutoplay);
    };

    window.addEventListener('pointerdown', unlockAutoplay, { once: true });
    window.addEventListener('touchstart', unlockAutoplay, { once: true });
    window.addEventListener('keydown', unlockAutoplay, { once: true });
  }

  const pendingNotice = consumePendingNotice();
  if (pendingNotice) {
    showFloatingNotice(pendingNotice);
  }

  const revealElements = document.querySelectorAll('.reveal');
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) entry.target.classList.add('in-view');
    });
  }, { threshold: 0.1 });
  revealElements.forEach(el => observer.observe(el));

  if (window.AOS) AOS.init({ duration: 900, once: true, offset: 80, easing: 'ease-out-cubic' });

  const counters = document.querySelectorAll('[data-count]');
  counters.forEach(counter => {
    const target = +counter.getAttribute('data-count');
    const suffix = counter.getAttribute('data-suffix') || '';
    const duration = 1200;
    const start = performance.now();
    const step = (now) => {
      const progress = Math.min((now - start) / duration, 1);
      const value = Math.floor(progress * target);
      counter.textContent = `${value}${suffix}`;
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  const heroCanvas = document.querySelector('#hero-canvas');
  if (heroCanvas) {
    const ctx = heroCanvas.getContext('2d');
    let width = heroCanvas.offsetWidth, height = heroCanvas.offsetHeight;
    heroCanvas.width = width; heroCanvas.height = height;
    const particles = Array.from({ length: 60 }, () => ({ x: Math.random() * width, y: Math.random() * height, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, size: Math.random() * 2 + 1 }));
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      particles.forEach(p => {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,117,31,.38)'; ctx.fill();
      });
      ctx.strokeStyle = 'rgba(255,255,255,.16)';
      ctx.lineWidth = 1;
      for (let i = 0; i < particles.length; i++) {
        for (let j = i + 1; j < particles.length; j++) {
          const a = particles[i], b = particles[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < 120) {
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
      }
      requestAnimationFrame(draw);
    };
    draw();
    window.addEventListener('resize', () => { width = heroCanvas.offsetWidth; height = heroCanvas.offsetHeight; heroCanvas.width = width; heroCanvas.height = height; });
  }

  const cursorDot = document.querySelector('.cursor-dot');
  const cursorOutline = document.querySelector('.cursor-outline');
  if (cursorDot && cursorOutline) {
    document.body.classList.add('cursor-enabled');
    window.addEventListener('mousemove', e => {
      cursorDot.style.left = `${e.clientX}px`; cursorDot.style.top = `${e.clientY}px`;
      cursorOutline.style.left = `${e.clientX}px`; cursorOutline.style.top = `${e.clientY}px`;
    });
    document.querySelectorAll('a, button, .project-card, .gallery-card, .service-card').forEach(el => {
      el.addEventListener('mouseenter', () => cursorOutline.style.transform = 'translate(-50%, -50%) scale(1.3)');
      el.addEventListener('mouseleave', () => cursorOutline.style.transform = 'translate(-50%, -50%) scale(1)');
    });
  }

  // Check for form submission success
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('success') === 'true') {
    showFloatingNotice('Thank you for reaching out! We\'ve received your message and will reply shortly.', 5000);
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  const form = document.querySelector('#contact-form');
  if (form) {
    const siteVisitToggleButton = form.querySelector('#toggle-site-visit');
    const siteVisitDropdown = form.querySelector('#site-visit-dropdown');
    const siteVisitFields = {
      companyName: form.querySelector('[name="svCompanyName"]'),
      projectLocation: form.querySelector('[name="svProjectLocation"]'),
      preferredDate: form.querySelector('[name="svPreferredDate"]'),
      preferredTime: form.querySelector('[name="svPreferredTime"]'),
      projectType: form.querySelector('[name="svProjectType"]'),
      projectDescription: form.querySelector('[name="svProjectDescription"]')
    };

    const siteVisitErrors = {
      companyName: form.querySelector('[data-error-for="svCompanyName"]'),
      projectLocation: form.querySelector('[data-error-for="svProjectLocation"]'),
      preferredDate: form.querySelector('[data-error-for="svPreferredDate"]'),
      preferredTime: form.querySelector('[data-error-for="svPreferredTime"]'),
      projectType: form.querySelector('[data-error-for="svProjectType"]'),
      projectDescription: form.querySelector('[data-error-for="svProjectDescription"]')
    };

    const siteVisitRequiredFieldNames = ['companyName', 'projectLocation', 'preferredDate', 'preferredTime', 'projectType', 'projectDescription'];
    const siteVisitTouchedFields = new Set();
    let siteVisitEnabled = false;

    const getTomorrowDate = () => {
      const tomorrow = new Date();
      tomorrow.setHours(0, 0, 0, 0);
      tomorrow.setDate(tomorrow.getDate() + 1);
      return tomorrow.toISOString().split('T')[0];
    };

    const isFutureDateValue = (value) => {
      if (!value) return false;
      const selectedDate = new Date(`${value}T00:00:00`);
      if (Number.isNaN(selectedDate.getTime())) return false;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return selectedDate > today;
    };

    const clearSiteVisitErrors = () => {
      Object.entries(siteVisitErrors).forEach(([fieldName, errorElement]) => {
        const field = siteVisitFields[fieldName];
        if (field) field.classList.remove('is-invalid');
        if (errorElement) errorElement.textContent = '';
      });
    };

    const getSiteVisitFieldError = (fieldName) => {
      if (!siteVisitEnabled) return '';

      const field = siteVisitFields[fieldName];
      const value = field?.value?.trim() || '';
      if (!value) return 'This field is required.';

      if (fieldName === 'preferredDate' && !isFutureDateValue(value)) {
        return 'Please select a future date.';
      }

      return '';
    };

    const validateSiteVisitField = (fieldName, showError) => {
      const field = siteVisitFields[fieldName];
      const errorElement = siteVisitErrors[fieldName];
      const errorMessage = getSiteVisitFieldError(fieldName);

      if (showError && field && errorElement) {
        field.classList.toggle('is-invalid', Boolean(errorMessage));
        errorElement.textContent = errorMessage;
      }

      return !errorMessage;
    };

    const validateSiteVisitSection = (showError) => {
      return siteVisitRequiredFieldNames.every(fieldName => validateSiteVisitField(fieldName, showError));
    };

    const setSiteVisitRequiredState = () => {
      // Keep site-visit fields optional at browser-validation level so
      // the main contact message can always be submitted.
      siteVisitRequiredFieldNames.forEach((fieldName) => {
        const field = siteVisitFields[fieldName];
        if (!field) return;
        field.required = false;
      });
    };

    const setSiteVisitDropdownOpen = (open) => {
      siteVisitEnabled = open;
      form?.classList.toggle('site-visit-open', open);
      siteVisitDropdown?.classList.toggle('is-open', open);
      siteVisitDropdown?.setAttribute('aria-hidden', String(!open));
      siteVisitToggleButton?.setAttribute('aria-expanded', String(open));
      if (siteVisitToggleButton) {
        siteVisitToggleButton.textContent = open ? 'Hide Site Visit Details' : 'Request Site Visit';
      }

      setSiteVisitRequiredState();

      if (open) {
        if (siteVisitFields.preferredDate) {
          siteVisitFields.preferredDate.min = getTomorrowDate();
        }
        siteVisitFields.projectLocation?.focus();
      } else {
        siteVisitTouchedFields.clear();
        clearSiteVisitErrors();
      }
    };

    siteVisitToggleButton?.addEventListener('click', () => {
      setSiteVisitDropdownOpen(!siteVisitEnabled);
    });

    Object.entries(siteVisitFields).forEach(([fieldName, field]) => {
      if (!field) return;

      const refreshValidation = () => {
        if (siteVisitTouchedFields.has(fieldName)) {
          validateSiteVisitField(fieldName, true);
        }
      };

      field.addEventListener('input', refreshValidation);
      field.addEventListener('change', refreshValidation);
      field.addEventListener('blur', () => {
        siteVisitTouchedFields.add(fieldName);
        validateSiteVisitField(fieldName, true);
      });
    });

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const fields = {
        name: form.querySelector('[name="name"]'),
        email: form.querySelector('[name="email"]'),
        phone: form.querySelector('[name="phone"]'),
        subject: form.querySelector('[name="subject"]'),
        message: form.querySelector('[name="message"]')
      };

      const payload = {
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        name: fields.name?.value.trim() || 'Client',
        email: fields.email?.value.trim() || '',
        phone: fields.phone?.value.trim() || '',
        subject: fields.subject?.value.trim() || 'New inquiry',
        message: fields.message?.value.trim() || '',
        sentAt: new Date().toISOString()
      };

      const siteVisitPayload = {
        companyName: siteVisitFields.companyName?.value.trim() || '',
        projectLocation: siteVisitFields.projectLocation?.value.trim() || '',
        preferredDate: siteVisitFields.preferredDate?.value || '',
        preferredTime: siteVisitFields.preferredTime?.value || '',
        projectType: siteVisitFields.projectType?.value || '',
        projectDescription: siteVisitFields.projectDescription?.value.trim() || ''
      };

      const hasAnySiteVisitInput = Object.values(siteVisitPayload).some(value => Boolean(value));
      const hasCompleteSiteVisit =
        Boolean(siteVisitPayload.companyName) &&
        Boolean(siteVisitPayload.projectLocation) &&
        Boolean(siteVisitPayload.preferredDate) &&
        isFutureDateValue(siteVisitPayload.preferredDate) &&
        Boolean(siteVisitPayload.preferredTime) &&
        Boolean(siteVisitPayload.projectType) &&
        Boolean(siteVisitPayload.projectDescription);

      if (siteVisitEnabled) {
        siteVisitRequiredFieldNames.forEach(fieldName => siteVisitTouchedFields.add(fieldName));
        validateSiteVisitSection(true);
      }

      if (hasAnySiteVisitInput) {
        const siteVisitMessageBlock = [
          hasCompleteSiteVisit ? '--- SITE VISIT REQUEST ---' : '--- SITE VISIT DETAILS (PARTIAL) ---',
          `Company Name: ${siteVisitPayload.companyName || 'N/A'}`,
          `Project Location: ${siteVisitPayload.projectLocation || 'N/A'}`,
          `Preferred Date: ${siteVisitPayload.preferredDate || 'N/A'}`,
          `Preferred Time: ${siteVisitPayload.preferredTime || 'N/A'}`,
          `Project Type: ${siteVisitPayload.projectType || 'N/A'}`,
          `Project Description: ${siteVisitPayload.projectDescription || 'N/A'}`
        ].join('\n');

        if (hasCompleteSiteVisit) {
          payload.subject = `Site Visit Request - ${siteVisitPayload.projectType || 'General'}`;
        }

        payload.siteVisit = siteVisitPayload;
        payload.message = [payload.message || 'Please see site visit request details below.', siteVisitMessageBlock]
          .filter(Boolean)
          .join('\n\n');
      }

      if (button) {
        button.disabled = true;
        button.textContent = 'Sending...';
      }

      try {
        const emailValidation = await validateRecipientEmail(payload.email);
        if (!emailValidation.ok) {
          if (button) {
            button.disabled = false;
            button.textContent = 'Send Message';
          }

          if (emailValidation.reason === 'invalid-format') {
            showFloatingNotice('Please enter a valid email address before sending.', 5000);
          } else {
            showFloatingNotice('Email domain is not valid/reachable. Please use an existing email address.', 5000);
          }
          return;
        }

        payload.email = emailValidation.email;

        // Save to Firebase and localStorage (with key capture)
        console.log('Saving message...');
        await saveMessageToSharedInbox(payload);
        console.log('Message saved successfully');

        const notificationResult = await sendNotificationEmails(payload);
        console.log('Email notification result:', notificationResult);

        if (notificationResult.userWarning) {
          showFloatingNotice('Message sent to admin. Confirmation email to sender may be delayed.', 5500);
        } else {
          showFloatingNotice(
            siteVisitEnabled
              ? 'Your message with site visit request has been sent. Our team will contact you to confirm the schedule.'
              : 'Thank you for reaching out. Please wait for our reply through email or phone call.',
            5000
          );
        }
        form.reset();
        setSiteVisitDropdownOpen(false);
        if (button) {
          button.textContent = 'Message Sent';
        }
        
        // Redirect to home after message is sent
        console.log('Scheduling redirect in 1.5 seconds...');
        setTimeout(() => {
          console.log('Executing redirect...');
          // Use a relative path so redirect works on both localhost and GitHub Pages.
          const homeUrl = '/';
          console.log('Redirecting to:', homeUrl);
          window.location.replace(homeUrl);
        }, 1500);
      } catch (error) {
        console.error('Unable to save message', error);
        if (button) {
          button.disabled = false;
          button.textContent = 'Send Message';
        }

        const message = getErrorText(error);
        const normalizedMessage = message.toLowerCase();
        if (error?.code === 'database-unavailable' || error?.code === 'database-write-failed') {
          showFloatingNotice('We could not save your inquiry. Please check your connection and try again.', 7000);
        } else if (message.includes('EmailJS credentials are not configured')) {
          showFloatingNotice('Email notification is not configured yet. Please set EmailJS keys/template IDs in assets/js/main.js.', 6500);
        } else if (message.includes('EmailJS SDK not loaded')) {
          showFloatingNotice('Email notification service failed to load. Refresh page and try again.', 5500);
        } else if (normalizedMessage.includes('domain') && normalizedMessage.includes('not allowed')) {
          showFloatingNotice('EmailJS blocked this website domain. Add this domain in EmailJS settings, then try again.', 7000);
        } else if (normalizedMessage.includes('template')) {
          showFloatingNotice('Email template error. Please verify Template IDs and required template variables in EmailJS.', 7000);
        } else if (normalizedMessage.includes('service')) {
          showFloatingNotice('Email service error. Please verify Service ID and connected Gmail service in EmailJS.', 7000);
        } else {
          showFloatingNotice(`Something went wrong: ${message}`, 7000);
        }
      }
    });
  }

  const galleryImages = [
    'assets/images/e8d0b20b-3735-4614-9d9f-8603090f4011.jpg',
    'assets/images/pdf_extracted/page_01_img_1.jpeg','assets/images/pdf_extracted/page_01_img_2.jpeg','assets/images/pdf_extracted/page_03_img_1.jpeg','assets/images/pdf_extracted/page_04_img_1.jpeg','assets/images/pdf_extracted/page_05_img_1.jpeg','assets/images/pdf_extracted/page_06_img_1.jpeg','assets/images/pdf_extracted/page_07_img_1.jpeg','assets/images/pdf_extracted/page_08_img_2.jpeg','assets/images/pdf_extracted/page_08_img_3.jpeg','assets/images/pdf_extracted/page_09_img_2.jpeg','assets/images/pdf_extracted/page_09_img_3.jpeg','assets/images/pdf_extracted/page_09_img_4.jpeg','assets/images/pdf_extracted/page_10_img_2.jpeg','assets/images/pdf_extracted/page_10_img_3.jpeg','assets/images/pdf_extracted/page_11_img_2.jpeg','assets/images/pdf_extracted/page_11_img_3.jpeg','assets/images/pdf_extracted/page_11_img_4.jpeg','assets/images/pdf_extracted/page_12_img_2.jpeg','assets/images/pdf_extracted/page_13_img_2.jpeg','assets/images/pdf_extracted/page_13_img_3.jpeg','assets/images/pdf_extracted/page_13_img_4.jpeg','assets/images/pdf_extracted/page_14_img_2.jpeg','assets/images/pdf_extracted/page_14_img_3.jpeg','assets/images/pdf_extracted/page_15_img_2.jpeg','assets/images/pdf_extracted/page_15_img_3.jpeg','assets/images/pdf_extracted/page_15_img_4.jpeg','assets/images/pdf_extracted/page_16_img_2.jpeg','assets/images/pdf_extracted/page_16_img_3.jpeg','assets/images/pdf_extracted/page_16_img_4.jpeg','assets/images/pdf_extracted/page_17_img_2.jpeg','assets/images/pdf_extracted/page_17_img_3.jpeg','assets/images/pdf_extracted/page_18_img_2.jpeg','assets/images/pdf_extracted/page_18_img_3.jpeg','assets/images/pdf_extracted/page_18_img_4.jpeg','assets/images/pdf_extracted/page_19_img_2.jpeg','assets/images/pdf_extracted/page_19_img_3.jpeg','assets/images/pdf_extracted/page_20_img_1.jpeg','assets/images/pdf_extracted/page_21_img_3.jpeg'
  ];
  const galleryContainer = document.querySelector('#gallery-grid');
  if (galleryContainer) {
    galleryContainer.innerHTML = galleryImages.map((src) => `
      <a class="gallery-card" href="${src}" data-glightbox="type:image">
        <img src="${src}" alt="S40 Construction project image" loading="lazy">
      </a>
    `).join('');

    galleryContainer.querySelectorAll('img').forEach((img) => {
      img.addEventListener('error', () => {
        const card = img.closest('.gallery-card');
        if (card) card.remove();
      }, { once: true });
    });

    galleryImages.slice(0, 8).forEach((src) => {
      const preload = new Image();
      preload.src = src;
    });

    if (window.GLightbox) {
      const galleryLightbox = new GLightbox({
        selector: '.gallery-card',
        touchNavigation: true,
        loop: true,
        closeButton: true,
        preload: true,
        openEffect: 'none',
        closeEffect: 'none',
        slideEffect: 'fade'
      });
      labelLightboxCloseButton(galleryLightbox);
    }
  }
});
