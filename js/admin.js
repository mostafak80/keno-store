/**
 * MOX STORE — Secure Admin Controller & Management Engine
 * Provides Role-Based Access Control (RBAC: Owner, Editor, Viewer),
 * cryptographic session management with 60-minute auto-lock,
 * dynamic Featured Card editor with instant live preview,
 * category & payment managers and the orders inspection modal.
 */
(function (root) {
  'use strict';

  // Helper selector
  const $ = id => document.getElementById(id);
  const esc = str => String(str ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));

  // --- Role-Based Access Control (RBAC) & Session Management ---
  const MoxAdminAuth = {
    SESSION_KEY: 'mox_admin_session_v3',

    getSession() {
      try {
        const raw = sessionStorage.getItem(this.SESSION_KEY) || localStorage.getItem(this.SESSION_KEY);
        if (!raw) return null;
        const session = JSON.parse(raw);
        if (!session || !session.role || !session.expiresAt) return null;

        if (Date.now() > session.expiresAt) {
          this.logout(false);
          return null;
        }

        return session;
      } catch (_) {
        return null;
      }
    },

    setSession(role, credentials = {}, remember = false) {
      const timeoutMs = remember
        ? 30 * 24 * 60 * 60 * 1000 // 30 days when "Remember me" is checked
        : (root.MoxConfig?.SESSION_TIMEOUT_MINUTES || 60) * 60 * 1000;
      const session = {
        role,
        email: credentials.email || 'admin@mox-store.local',
        name: credentials.name || 'مدير المتجر',
        photo: credentials.photo || '',
        loginMethod: credentials.loginMethod || 'google',
        remember: Boolean(remember),
        authTime: Date.now(),
        expiresAt: Date.now() + timeoutMs
      };
      try {
        sessionStorage.setItem(this.SESSION_KEY, JSON.stringify(session));
        if (remember) {
          localStorage.setItem(this.SESSION_KEY, JSON.stringify(session));
        } else {
          localStorage.removeItem(this.SESSION_KEY);
        }
      } catch (_) {}

      // Reveal admin buttons across header and navigation
      const hBtn = $('headerAdminBtn');
      const nLink = $('navAdminLink');
      if (hBtn) hBtn.hidden = false;
      if (nLink) nLink.hidden = false;

      return session;
    },

    logout(isTimeout = false) {
      try {
        sessionStorage.removeItem(this.SESSION_KEY);
        localStorage.removeItem(this.SESSION_KEY);
      } catch (_) {}

      const hBtn = $('headerAdminBtn');
      const nLink = $('navAdminLink');
      if (hBtn) hBtn.hidden = true;
      if (nLink) nLink.hidden = true;

      if (root.MoxFirebase && typeof root.MoxFirebase.signOut === 'function') {
        root.MoxFirebase.signOut().catch(() => {});
      }
      if (isTimeout) {
        alert('اللوحة اتقفلت لأنها فضلت مفتوحة من غير استخدام. سجّل الدخول تاني؛ تعديلاتك محفوظة على الجهاز ده.');
      }
      location.hash = '#catalog';
      if (typeof window !== 'undefined' && window.__MOX_TEST_ENV__) return;
      location.reload();
    },

    hasPermission(action) {
      const session = this.getSession();
      if (!session) return false;
      const roleConfig = (root.MoxConfig?.ADMIN_ROLES || {})[session.role.toUpperCase()];
      if (!roleConfig) return false;
      return (roleConfig.permissions || []).includes(action);
    }
  };

  // --- Admin Controller Definition ---
  const MoxAdmin = {
    auth: MoxAdminAuth,
    timerInterval: null,
    initialized: false,

    async init() {
      if (!this.initialized) {
        this.initialized = true;
        this.bindLoginGate();
        this.bindFeaturedEditor();
        this.startSessionTimer();
        let lastTouch = 0;
        const touch = () => {
          if ($('adminView')?.hidden || Date.now() - lastTouch < 15000) return;
          const active = MoxAdminAuth.getSession();
          if (!active) return;
          lastTouch = Date.now();
          active.expiresAt = lastTouch + (root.MoxConfig?.SESSION_TIMEOUT_MINUTES || 60) * 60000;
          try { sessionStorage.setItem(MoxAdminAuth.SESSION_KEY, JSON.stringify(active)); } catch (_) {}
        };
        document.addEventListener('pointerdown', touch, { passive:true });
        document.addEventListener('keydown', touch);
      }

      let session = MoxAdminAuth.getSession();
      const currentFbUser = root.MoxFirebase?.getCurrentUser?.();
      if (!session && currentFbUser?.email && root.MoxFirebase?.checkAdminAuthorization) {
        try {
          const authCheck = await root.MoxFirebase.checkAdminAuthorization(currentFbUser.email);
          if (authCheck && authCheck.authorized) {
            const role = String(authCheck.role || 'OWNER').toUpperCase();
            session = MoxAdminAuth.setSession(role, {
              email: currentFbUser.email,
              name: currentFbUser.displayName || currentFbUser.email,
              photo: currentFbUser.photoURL || ''
            });
          }
        } catch (_) {}
      }

      // If not authenticated as admin, strictly kick out and do not open workspace
      if (!session) {
        if ($('storefront')) {
          $('storefront').hidden = false;
          $('storefront').style.removeProperty('display');
        }
        if ($('adminView')) {
          $('adminView').hidden = true;
          $('adminView').style.setProperty('display', 'none', 'important');
        }
        if ($('adminWorkspace')) $('adminWorkspace').hidden = true;
        if ($('adminLogin')) $('adminLogin').hidden = true;
        if (location.hash === '#admin' || location.hash.startsWith('#admin/')) {
          location.hash = '#catalog';
        }
        if (typeof root.showToast === 'function') {
          root.showToast('عفواً، لوحة التحكم مخصصة لمدير المتجر فقط بعد تسجيل الدخول بحسابه في الموقع.');
        }
        return;
      }

      if (typeof root.ensureAdminWorkspace === 'function') {
        try {
          await root.ensureAdminWorkspace(session);
        } catch (_) {}
      }
      this.unlockWorkspace(session);
    },

    startSessionTimer() {
      if (this.timerInterval) clearInterval(this.timerInterval);
      this.timerInterval = setInterval(() => {
        const session = MoxAdminAuth.getSession();
        const timerText = $('sessionTimerText');
        if (!session || !timerText) return;

        const remainingMs = Math.max(0, session.expiresAt - Date.now());
        if (remainingMs <= 0) {
          MoxAdminAuth.logout(true);
          return;
        }

        const mins = Math.floor(remainingMs / 60000);
        const secs = Math.floor((remainingMs % 60000) / 1000);
        timerText.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      }, 1000);
    },

    async showLoginGate() {
      if ($('storefront')) {
        $('storefront').hidden = true;
        $('storefront').style.setProperty('display', 'none', 'important');
      }
      if ($('adminView')) {
        $('adminView').hidden = false;
        $('adminView').style.setProperty('display', 'block', 'important');
      }
      if ($('adminHeading')) $('adminHeading').hidden = true;
      if ($('adminLogin')) $('adminLogin').hidden = false;
      if ($('adminWorkspace')) $('adminWorkspace').hidden = true;

      const errEl = $('loginError');
      const errText = $('loginErrorText') || errEl;
      const currentFbUser = root.MoxFirebase?.getCurrentUser?.();
      if (currentFbUser && currentFbUser.email && root.MoxFirebase?.checkAdminAuthorization) {
        try {
          const authCheck = await root.MoxFirebase.checkAdminAuthorization(currentFbUser.email);
          if (!authCheck?.authorized && errEl) {
            errText.textContent = `أنت مسجّل الدخول بحساب (${currentFbUser.email}) وهو حساب عميل. لوحة التحكم مخصصة للمشرفين والمسؤولين فقط.`;
            errEl.hidden = false;
          }
        } catch (_) {}
      }
    },

    unlockWorkspace(session) {
      if ($('storefront')) {
        $('storefront').hidden = true;
        $('storefront').style.setProperty('display', 'none', 'important');
      }
      if ($('adminView')) {
        $('adminView').hidden = false;
        $('adminView').style.setProperty('display', 'block', 'important');
      }
      if ($('adminHeading')) $('adminHeading').hidden = false;
      if ($('adminLogin')) $('adminLogin').hidden = true;
      if ($('adminWorkspace')) $('adminWorkspace').hidden = false;

      // Reveal admin buttons across header and navigation
      if ($('headerAdminBtn')) $('headerAdminBtn').hidden = false;
      if ($('navAdminLink')) $('navAdminLink').hidden = false;

      // Update Role Badge (OWNER, EDITOR, VIEWER)
      const badge = $('adminRoleBadge');
      if (badge) {
        const roles = root.MoxConfig?.ADMIN_ROLES || {};
        const roleKey = String(session.role || 'OWNER').toUpperCase();
        const roleInfo = roles[roleKey] || { label: roleKey, badgeClass: 'owner-role-badge' };
        badge.textContent = roleInfo.label;
        badge.className = `status-pill ${roleInfo.badgeClass || 'active-pill'}`;
      }

      // Role-based UI restrictions
      this.applyRoleRestrictions(session.role);
      const section = location.hash.split('/')[1];
      if (section && document.querySelector(`#adminSide [data-admin-tab="${CSS.escape(section)}"][aria-selected="false"]`)) root.openAdminTab?.(section);

      // Render Admin Tabs safely
      try {
        if (typeof root.renderAdminStore === 'function') {
          root.renderAdminStore();
        }
      } catch (err) {
        console.error('Error in renderAdminStore:', err);
      }
      try {
        this.renderAdminFeatured();
      } catch (err) {
        console.error('Error in renderAdminFeatured:', err);
      }
      try {
        this.subscribeRealtimeOrders();
      } catch (err) {
        console.error('Error in subscribeRealtimeOrders:', err);
      }
      try {
        if (typeof root.initDesignAdminPanel === 'function') {
          root.initDesignAdminPanel();
        }
      } catch (err) {
        console.error('Error in initDesignAdminPanel:', err);
      }
      try {
        if (typeof root.initMobileDesignPanel === 'function') {
          root.initMobileDesignPanel();
        }
      } catch (err) {
        console.error('Error in initMobileDesignPanel:', err);
      }
      try {
        if (typeof root.initTextsAdminPanel === 'function') {
          root.initTextsAdminPanel();
        }
      } catch (err) {
        console.error('Error in initTextsAdminPanel:', err);
      }
    },


    /** The cloud rules enforce these limits; here the page just does not offer what the account cannot do. */
    applyRoleRestrictions(role) {
      const current = String(role || 'VIEWER').toUpperCase();
      const view = $('adminView');
      view.dataset.role = current;
      const ownerOnly = ['adminPayments', 'adminSettings', 'adminDesign'];
      document.querySelectorAll('#adminSide [data-admin-tab]').forEach(tab => {
        tab.hidden = current !== 'OWNER' && ownerOnly.includes(tab.dataset.adminTab);
      });
      const message = $('adminMessage');
      if (message && current !== 'OWNER') {
        message.textContent = current === 'EDITOR'
          ? 'حسابك محرر: تقدر تعدّل الخدمات والعروض والأقسام والنصوص. النشر وطرق الدفع والإعدادات عند مالك المتجر.'
          : 'حسابك للمراجعة بس: تقدر تشوف كل حاجة، من غير تعديل أو حذف أو نشر.';
        message.hidden = false;
      }
      if (current !== 'VIEWER' || view.dataset.guarded) return;
      view.dataset.guarded = '1';
      const reading = '[data-admin-tab],.admin-side,.admin-menu-btn,.admin-scrim,#previewDraft,[data-order-action="view-details"],[data-order-action="view-receipt"],[data-order-action="download-receipt"],[type="search"],select[id*="Filter"],.view-toggle-btn,.texts-pill-btn,.texts-section-header,#refreshCareAdmin,summary';
      const guard = event => {
        if (view.dataset.role !== 'VIEWER' || event.target.closest(reading)) return;
        if (event.type === 'click' && !event.target.closest('button,a,input,select,textarea,label')) return;
        event.preventDefault(); event.stopImmediatePropagation();
        if (event.type === 'click') root.showToast?.('حسابك للمراجعة بس، ومش بيقدر يعدّل.');
      };
      for (const type of ['click', 'input', 'change', 'submit']) view.addEventListener(type, guard, true);
    },

    bindLoginGate() {
      // Google sign-in is the only way in
      const googleBtn = $('googleSignInBtn');
      if (!googleBtn) return;

      googleBtn.addEventListener('click', async () => {
        const errEl = $('loginError');
        const errText = $('loginErrorText') || errEl;
        if (errEl) errEl.hidden = true;

        if (location.protocol === 'file:') {
          if (errEl) {
            errText.textContent = 'تسجيل الدخول بحساب Google يتطلب تشغيل الموقع على خادم ويب (HTTP/HTTPS).';
            errEl.hidden = false;
          }
          return;
        }

        if (!root.MoxFirebase || typeof root.MoxFirebase.signInWithGoogle !== 'function' || !root.MoxFirebase.isConfigured()) {
          if (errEl) {
            errText.textContent = 'خدمة Firebase غير مفعلة حالياً. راجع اتصال الإنترنت وحاول تاني.';
            errEl.hidden = false;
          }
          return;
        }

        try {
          googleBtn.disabled = true;
          googleBtn.style.opacity = '0.7';
          const labelSpan = googleBtn.querySelector('.google-btn-text') || googleBtn.querySelector('span:last-child');
          if (labelSpan) labelSpan.textContent = 'جاري التحقق من الحساب...';

          const user = await root.MoxFirebase.signInWithGoogle();
          if (!user || !user.email) {
            throw new Error('لم يتم استلام بيانات الحساب من Google.');
          }

          // Verify Whitelist Authorization against the built-in list / Firestore
          const authCheck = await root.MoxFirebase.checkAdminAuthorization(user.email);
          if (!authCheck || !authCheck.authorized) {
            throw new Error(`حسابك (${user.email}) مسجل كعميل. لوحة التحكم مخصصة لمديري ومشرفي المتجر فقط.`);
          }

          const role = String(authCheck.role || 'OWNER').toUpperCase();
          const session = MoxAdminAuth.setSession(role, {
            email: user.email,
            name: user.displayName || user.email,
            photo: user.photoURL || '',
            loginMethod: 'google'
          }, true);

          if (typeof root.ensureAdminWorkspace === 'function') {
            try {
              await root.ensureAdminWorkspace(session);
            } catch (_) {}
          }

          MoxAdmin.unlockWorkspace(session);
          if (typeof root.showToast === 'function') {
            root.showToast(`مرحبًا بك ${user.displayName || user.email}! تم فتح لوحة الإدارة بنجاح.`);
          }
        } catch (err) {
          if (errEl) {
            errText.textContent = err.message || 'فشل تسجيل الدخول بحساب Google.';
            errEl.hidden = false;
          }
        } finally {
          if (googleBtn) {
            googleBtn.disabled = false;
            googleBtn.style.opacity = '1';
            const labelSpan = googleBtn.querySelector('.google-btn-text') || googleBtn.querySelector('span:last-child');
            if (labelSpan) labelSpan.textContent = 'الدخول بحساب Google';
          }
        }
      });
    },

    // --- Dynamic Featured Card Controller ---
    bindFeaturedEditor() {
      // Theme Chips Click
      document.querySelectorAll('#fcThemeSelector .theme-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          document.querySelectorAll('#fcThemeSelector .theme-chip').forEach(c => c.classList.remove('selected'));
          chip.classList.add('selected');
          const radio = chip.querySelector('input[type="radio"]');
          if (radio) radio.checked = true;
          this.updateLivePreview();
        });
      });

      // Inputs real-time listener for instant live preview
      [
        'fcEnabledInput', 'fcBadgeInput', 'fcTitle1Input', 'fcTitle2Input',
        'fcDescInput', 'fcQuantityInput', 'fcPriceInput', 'fcButtonTextInput',
        'fcTaglineInput', 'fcIconSelect', 'fcSizeInput', 'fcWidthInput'
      ].forEach(id => {
        $(id)?.addEventListener('input', () => this.updateLivePreview());
        $(id)?.addEventListener('change', () => this.updateLivePreview());
      });

      // Service & Plan selection auto-fill
      $('fcServiceSelect')?.addEventListener('change', () => {
        this.populatePlansForService($('fcServiceSelect').value);
        this.autoFillFromService();
      });

      $('fcPlanSelect')?.addEventListener('change', () => {
        this.autoFillFromPlan();
      });

      // Save Featured Card to Draft
      $('saveFeaturedBtn')?.addEventListener('click', () => {
        if (!MoxAdminAuth.hasPermission('edit_content')) {
          root.showToast('ليس لديك صلاحية لتعديل البطاقة المميزة.');
          return;
        }

        try {
          const draft = root.getAdminDraft ? root.getAdminDraft() : null;
          if (!draft) return;

          const theme = document.querySelector('input[name="fcTheme"]:checked')?.value || 'red';
          const icon = $('fcIconSelect')?.value || 'gamepad-2';

          const linkedService = draft.services.find(s => s.id === $('fcServiceSelect')?.value && s.visible && s.available !== false && s.status !== 'unavailable');
          const linkedPlan = linkedService?.plans?.find(p => p.id === $('fcPlanSelect')?.value && p.available);
          if ($('fcEnabledInput')?.checked && !linkedPlan) {
            throw new Error('اختار خدمة ظاهرة وعرض متاح للبطاقة الرئيسية.');
          }
          this.updateLivePreview();
          draft.featuredCard = {
            enabled: $('fcEnabledInput')?.checked !== false,
            size: $('fcSizeInput')?.value || 'standard',
            widthPercent: Number($('fcWidthInput')?.value || 100),
            badge: $('fcBadgeInput')?.value.trim() || 'الأكثر طلبًا',
            icon,
            titleLine1: $('fcTitle1Input')?.value.trim() || 'PLAY MORE',
            titleLine2: $('fcTitle2Input')?.value.trim() || 'WITH MOX.',
            description: $('fcDescInput')?.value.trim() || '',
            serviceId: $('fcServiceSelect')?.value || '',
            planId: $('fcPlanSelect')?.value || '',
            offerQuantity: $('fcQuantityInput')?.value.trim() || '',
            offerPrice: $('fcPriceInput')?.value.trim() || '',
            buttonText: $('fcButtonTextInput')?.value.trim() || 'اكتشف العروض',
            theme,
            tagline: $('fcTaglineInput')?.value.trim() || 'MOX / FEATURED'
          };

          // Keep the older page visibility control in sync with this card's switch.
          draft.settings.sectionVisibility ||= {};
          draft.settings.sectionVisibility.heroFeature = draft.featuredCard.enabled;

          if (typeof root.saveAdminDraft === 'function') {
            root.saveAdminDraft();
          }

          if (typeof root.showToast === 'function') {
            root.showToast('تم حفظ إعدادات البطاقة المميزة في المسودة بنجاح.');
          }
        } catch (err) {
          root.showToast(`البطاقة ما اتحفظتش: ${err.message}`);
        }
      });
    },

    renderAdminFeatured() {
      const draft = root.getAdminDraft ? root.getAdminDraft() : null;
      if (!draft) return;

      const fc = draft.featuredCard || {
        enabled: true,
        badge: 'الأكثر طلبًا',
        icon: 'gamepad-2',
        titleLine1: 'PLAY MORE',
        titleLine2: 'WITH MOX.',
        description: 'شحن ببجي العالمية — شحن فوري وآمن بالـ ID',
        serviceId: 'pubg',
        planId: 'pubg-8',
        offerQuantity: '325 شدة',
        offerPrice: '295 جنيه',
        buttonText: 'شوف كل عروض ببجي',
        theme: 'red',
        tagline: 'MOX / FEATURED'
      };

      // Set values in inputs
      if ($('fcEnabledInput')) $('fcEnabledInput').checked = fc.enabled !== false && draft.settings.sectionVisibility?.heroFeature !== false;
      if ($('fcSizeInput')) $('fcSizeInput').value = fc.size || 'standard';
      if ($('fcWidthInput')) $('fcWidthInput').value = fc.widthPercent || 100;
      if ($('fcBadgeInput')) $('fcBadgeInput').value = fc.badge || '';
      if ($('fcTitle1Input')) $('fcTitle1Input').value = fc.titleLine1 || '';
      if ($('fcTitle2Input')) $('fcTitle2Input').value = fc.titleLine2 || '';
      if ($('fcDescInput')) $('fcDescInput').value = fc.description || '';
      if ($('fcQuantityInput')) $('fcQuantityInput').value = fc.offerQuantity || '';
      if ($('fcPriceInput')) $('fcPriceInput').value = fc.offerPrice || '';
      if ($('fcButtonTextInput')) $('fcButtonTextInput').value = fc.buttonText || '';
      if ($('fcTaglineInput')) $('fcTaglineInput').value = fc.tagline || '';

      // Populate Icons
      const iconSelect = $('fcIconSelect');
      if (iconSelect) {
        const iconsList = ['gamepad-2', 'sparkles', 'zap', 'clapperboard', 'star', 'flame', 'crown', 'coins', 'trophy', 'globe'];
        const iconLabels = root.MoxConfig?.ICON_LABELS || {};
        iconSelect.innerHTML = iconsList.map(name => `
          <option value="${name}" ${name === fc.icon ? 'selected' : ''}>
            ${iconLabels[name] || name} (${name})
          </option>
        `).join('');
      }

      // Populate Services
      const srvSelect = $('fcServiceSelect');
      if (srvSelect) {
        srvSelect.innerHTML = '<option value="">-- اختر الخدمة المرتبطة بالعرض --</option>' +
          draft.services.map(s => `<option value="${s.id}" ${s.id === fc.serviceId ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
      }

      this.populatePlansForService(fc.serviceId, fc.planId);

      // Select theme radio
      const themeRadios = document.querySelectorAll('input[name="fcTheme"]');
      themeRadios.forEach(r => {
        const isMatch = r.value === (fc.theme || 'red');
        r.checked = isMatch;
        r.closest('.theme-chip')?.classList.toggle('selected', isMatch);
      });

      this.updateLivePreview();
    },

    populatePlansForService(serviceId, selectedPlanId = '') {
      const planSelect = $('fcPlanSelect');
      if (!planSelect) return;

      const draft = root.getAdminDraft ? root.getAdminDraft() : null;
      const srv = draft?.services.find(s => s.id === serviceId);

      if (!srv || !srv.plans || srv.plans.length === 0) {
        planSelect.innerHTML = '<option value="">-- لا توجد عروض محددة لهذه الخدمة --</option>';
        return;
      }

      selectedPlanId = selectedPlanId || srv.plans.find(p => p.available)?.id || '';
      planSelect.innerHTML = '<option value="">-- اختيار العرض المحدد --</option>' +
        srv.plans.map(p => `
          <option value="${p.id}" ${!p.available ? 'disabled' : ''} ${p.id === selectedPlanId ? 'selected' : ''}>
            ${esc(p.label)} (${p.price} ج.م)
          </option>
        `).join('');
    },

    autoFillFromService() {
      const srvId = $('fcServiceSelect')?.value;
      const draft = root.getAdminDraft ? root.getAdminDraft() : null;
      const srv = draft?.services.find(s => s.id === srvId);
      if (!srv) return;

      if ($('fcDescInput') && !$('fcDescInput').value) {
        $('fcDescInput').value = srv.description || '';
      }
      if ($('fcButtonTextInput') && (!$('fcButtonTextInput').value || $('fcButtonTextInput').value === 'اكتشف العروض')) {
        $('fcButtonTextInput').value = `شوف عروض ${srv.name}`;
      }
      this.updateLivePreview();
    },

    autoFillFromPlan() {
      const srvId = $('fcServiceSelect')?.value;
      const planId = $('fcPlanSelect')?.value;
      const draft = root.getAdminDraft ? root.getAdminDraft() : null;
      const srv = draft?.services.find(s => s.id === srvId);
      const plan = srv?.plans?.find(p => p.id === planId);
      if (!plan) return;

      if ($('fcQuantityInput')) $('fcQuantityInput').value = plan.label;
      if ($('fcPriceInput')) $('fcPriceInput').value = `${plan.price} جنيه`;
      this.updateLivePreview();
    },

    updateLivePreview() {
      const previewCard = $('adminHeroPreview');
      if (!previewCard) return;

      const theme = document.querySelector('input[name="fcTheme"]:checked')?.value || 'red';
      const badge = $('fcBadgeInput')?.value.trim() || 'الأكثر طلبًا';
      const icon = $('fcIconSelect')?.value || 'gamepad-2';
      const title1 = $('fcTitle1Input')?.value.trim() || 'PLAY MORE';
      const title2 = $('fcTitle2Input')?.value.trim() || 'WITH MOX.';
      const desc = $('fcDescInput')?.value.trim() || 'شحن ببجي العالمية — شحن فوري وآمن بالـ ID';
      const draft = root.getAdminDraft ? root.getAdminDraft() : null;
      const service = draft?.services.find(s => s.id === $('fcServiceSelect')?.value);
      const plan = service?.plans?.find(p => p.id === $('fcPlanSelect')?.value && p.available);
      const qty = plan?.label || 'اختر عرض متاح';
      const price = plan ? `${plan.price} جنيه` : '—';
      if ($('fcQuantityInput')) $('fcQuantityInput').value = plan?.label || '';
      if ($('fcPriceInput')) $('fcPriceInput').value = plan ? price : '';
      const btnText = $('fcButtonTextInput')?.value.trim() || 'شوف كل عروض ببجي';
      const tagline = $('fcTaglineInput')?.value.trim() || 'MOX / FEATURED';

      // Update Theme Class
      previewCard.className = `hero-feature hero-theme-${theme}`;
      previewCard.dataset.size = $('fcSizeInput')?.value || 'standard';
      previewCard.style.setProperty('--feature-width', `${$('fcWidthInput')?.value || 100}%`);
      if ($('fcWidthValue')) $('fcWidthValue').textContent = `${$('fcWidthInput')?.value || 100}%`;
      const enabled = $('fcEnabledInput')?.checked !== false;
      const available = service?.visible && service.available !== false && service.status !== 'unavailable' && plan;
      previewCard.hidden = !enabled || !available;
      if ($('fcPreviewStatus')) $('fcPreviewStatus').textContent = !enabled ? 'البطاقة مخفية. علّم على «إظهار البطاقة» عشان ترجع تظهر.' : !available ? 'اختار خدمة ظاهرة وعرضًا متاحًا لعرض المعاينة.' : 'المقاس بيتظبط لوحده على حسب الشاشة.';

      if ($('previewBadge')) $('previewBadge').textContent = badge;
      if ($('previewIcon')) $('previewIcon').innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${root.MOX_ICONS?.[icon] || ''}</svg>`;
      if ($('previewTitleLine1')) $('previewTitleLine1').textContent = title1;
      if ($('previewTitleLine2')) $('previewTitleLine2').textContent = title2;
      if ($('previewDescription')) $('previewDescription').textContent = desc;
      if ($('previewQuantity')) $('previewQuantity').innerHTML = `${esc(qty)}`;
      if ($('previewPrice')) $('previewPrice').innerHTML = `${esc(price)}`;
      if ($('previewButtonText')) $('previewButtonText').textContent = btnText;
      if ($('previewTagline')) $('previewTagline').textContent = tagline;

      if (root.Icons && typeof root.Icons.hydrate === 'function') {
        root.Icons.hydrate();
      }
    },



    unsubscribeOrders: null,
    async subscribeRealtimeOrders() {
      if (this.unsubscribeOrders) return; // Coming back from the preview keeps the same live listener.

      if (root.MoxFirebase && typeof root.MoxFirebase.subscribeOrders === 'function') {
        this.unsubscribeOrders = await root.MoxFirebase.subscribeOrders(orders => root.setAdminOrders?.(orders), err => {
          console.warn('Real-time orders listener note:', err.message);
        });
      }
    }
  };

  root.MoxAdmin = MoxAdmin;
  root.MoxAdminAuth = MoxAdminAuth;
})(typeof window !== 'undefined' ? window : this);
