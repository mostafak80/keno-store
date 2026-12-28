/**
 * MOX STORE — Catalog Validation, Parser & Serializer
 * Enforces schema integrity, phone auto-normalization, category management checks,
 * service keywords / aliases, InstaPay settings, promo badges, and strikethrough original prices.
 */
(function (root) {
  'use strict';

  const plainObject = x => x && typeof x === 'object' && !Array.isArray(x);

  function requireString(value, max, label, allowEmpty = false) {
    if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) {
      throw new Error(`قيمة غير صالحة في ${label}.`);
    }
    return value.trim();
  }

  // Keep older saved catalog and interface copy consistent with the store's offer terminology.
  function displayString(value, max, label, allowEmpty = false) {
    return requireString(value, max, label, allowEmpty).replace(/باقات/g, 'عروض').replace(/باقة/g, 'عرض');
  }

  // Migrate only known old names from saved catalogs; owner-renamed services stay editable.
  const bilingualNames = {
    "pubg": ["ببجي العالمية","ببجي العالمية — PUBG Global"],
    "netflix": ["نتفليكس — أفلام ومسلسلات","نتفليكس — Netflix"],
    "chatgpt": ["شات جي بي تي — مساعد للكتابة والدراسة","شات جي بي تي — ChatGPT"],
    "shahid": ["شاهد — مسلسلات وبرامج عربية","شاهد — Shahid"],
    "efootball": ["بيس إي فوتبول — شحن كوينز","إي فوتبول — eFootball"],
    "tiktok": ["تيك توك — شحن عملات","شحن عملات تيك توك — TikTok Coins"],
    "pubg-korea": ["ببجي الكورية","ببجي الكورية — PUBG Korea"],
    "roblox": ["روبلوكس — شحن روبوكس","روبلوكس — Roblox"],
    "free-fire": ["فري فاير — جواهر وعضويات","فري فاير — Free Fire"],
    "fc-mobile": ["إف سي موبايل — شحن عملات","إف سي موبايل — FC Mobile"],
    "yalla-ludo": ["يلا لودو — شحن ذهب وجواهر","يلا لودو — Yalla Ludo"],
    "pubg-vietnam": ["ببجي الفيتنامية","ببجي الفيتنامية — PUBG Vietnam"],
    "mobile-legends": ["موبايل ليجندز — شحن عملات","موبايل ليجند — Mobile Legends"],
    "blood-strike": ["بلود سترايك — شحن اللعبة","بلود سترايك — Blood Strike"],
    "coin-master": ["كوين ماستر — شحن اللعبة","كوين ماستر — Coin Master"],
    "other-games": ["أي لعبة أخرى","أي لعبة أخرى — Other Games"],
    "osn": ["أو إس إن بلس — أفلام ومسلسلات","أو إس إن بلس — OSN+"],
    "yango": ["يانجو بلاي — مشاهدة وترفيه","يانجو بلاي — Yango Play"],
    "crunchyroll": ["كرانشي رول — مشاهدة أنمي","كرانشي رول — Crunchyroll"],
    "iptv": ["آي بي تي في — عروض مشاهدة","آي بي تي في — IPTV"],
    "music": ["اشتراكات الموسيقى","اشتراكات الموسيقى — Music Subscriptions"],
    "gemini": ["جيميني — مساعد جوجل الذكي","جيميني — Google Gemini"],
    "claude": ["كلود — مساعد للكتابة والبرمجة","كلود — Claude"],
    "other-ai": ["أي منصة ذكاء اصطناعي","أي منصة ذكاء اصطناعي — Other AI Platforms"],
    "google-play": ["جوجل بلاي — تطبيقات وألعاب","جوجل بلاي — Google Play"],
    "app-store": ["آب ستور — تطبيقات آيفون","آب ستور — App Store"],
    "software": ["البرامج والخدمات المدفوعة","البرامج والخدمات الرقمية — Software & Digital Services"],
    "renew": ["الاشتراكات والتجديد","تجديد الاشتراكات — Subscription Renewals"],
    "courses": ["دفع الكورسات","دفع الكورسات — Course Payments"],
    "websites": ["دفع المواقع والاشتراكات","دفع المواقع والاشتراكات — Website & Subscription Payments"],
    "paypal": ["باي بال — تحويل رصيد","تحويلات باي بال — PayPal Transfers"],
    "online-buy": ["الشراء أونلاين","الشراء أونلاين — Online Shopping"],
    "facebook-ads": ["فيسبوك — إعلانات ممولة","إعلانات فيسبوك — Facebook Ads"],
    "instagram-ads": ["إنستجرام — إعلانات ممولة","إعلانات إنستجرام — Instagram Ads"],
    "tiktok-ads": ["تيك توك — إعلانات ممولة","إعلانات تيك توك — TikTok Ads"],
    "snapchat-ads": ["سناب شات — إعلانات ممولة","إعلانات سناب شات — Snapchat Ads"],
    "campaigns": ["إدارة الحملات الإعلانية","إدارة الحملات الإعلانية — Ad Campaign Management"],
    "design": ["التصميم والمحتوى الإعلاني","التصميم والمحتوى الإعلاني — Design & Ad Content"],
    "facebook-pages": ["فيسبوك — صفحات متاحة","صفحات فيسبوك — Facebook Pages"],
    "social-setup": ["تجهيز وإدارة الصفحات","تجهيز وإدارة الصفحات — Social Media Setup & Management"],
    "custom-service": ["خدمة رقمية حسب طلبك","خدمة رقمية حسب طلبك — Custom Digital Service"]
  };
  function serviceName(service) {
    const name = displayString(service.name, 100, 'اسم الخدمة');
    const entry = Object.hasOwn(bilingualNames, service.id) ? bilingualNames[service.id] : null;
    if (service.id === 'mobile-legends' && /^موبايل ليجندز(?: — Mobile Legends)?$/.test(name)) return 'موبايل ليجند — Mobile Legends';
    if (service.id === 'efootball' && /^بيس إي فوتبول(?: — eFootball)?$/.test(name)) return 'إي فوتبول — eFootball';
    return entry && (name === entry[0] || name === entry[0].split('—')[0].trim()) ? entry[1] : name;
  }

  function validId(id) {
    return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id);
  }

  /**
   * Normalizes Egyptian and international phone numbers.
   * Converts 010... -> 2010... and strips +, spaces, dashes.
   */
  function normalizePhone(phone) {
    if (!phone) return '';
    let digits = String(phone).replace(/[^\d]/g, '');
    if (/^01[0125]\d{8}$/.test(digits)) {
      digits = '2' + digits;
    }
    return digits;
  }

  // Media values are data, never executable HTML or arbitrary URL schemes.
  function media(value, kind) {
    const v = requireString(value || '', 160000, 'ملف المساعدة', true);
    if (!v) return '';
    if (/^(\.\/)?assets\/[a-zA-Z0-9_./-]+$/.test(v) && !v.includes('..')) return v;
    if (/^https:\/\//i.test(v)) { const u = new URL(v); if (!u.username && !u.password) return u.href; }
    const pattern = kind === 'audio' ? /^data:audio\/(mpeg|mp3|wav|ogg|webm);base64,[A-Za-z0-9+/=]+$/ : /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
    if (pattern.test(v)) return v;
    throw new Error('استخدم رابط HTTPS أو ملفًا من assets أو ملف صورة/صوت مدعوم.');
  }

  function fulfillment(service) {
    const f = service.fulfillment || {};
    const fields = f.fields ?? [{ id: 'details', type: 'text', label: service.accountFieldLabel || 'بيانات تنفيذ الخدمة', placeholder: service.accountFieldPlaceholder || '', hint: service.accountFieldDesc || 'وضّح المطلوب؛ سنتفق على طريقة التنفيذ عبر واتساب.', required: false }];
    if (!Array.isArray(fields) || fields.length > 12) throw new Error('الحد الأقصى 12 خانة لكل خدمة.');
    const ids = new Set();
    const result = {
      title: displayString(f.title || 'بيانات الحساب / الشحن', 100, 'عنوان بيانات الشحن'),
      description: displayString(f.description || 'اكتب بيانات هذه الخدمة فقط، وراجعها قبل إرسال الطلب.', 500, 'شرح الشحن'),
      securityNote: displayString(f.securityNote || 'نستخدم البيانات المحددة لتنفيذ هذه الخدمة. لا ترسل بيانات بطاقتك البنكية أو رموز التحقق.', 500, 'وصف الخصوصية'),
      audio: [0,1,2].map(i => media(f.audio?.[i], 'audio')),
      featuredPlanIds: Array.isArray(f.featuredPlanIds) ? [...new Set(f.featuredPlanIds)].filter(id => service.plans?.some(p => p.id === id)).slice(0,8) : [],
      fields: fields.map(field => {
        if (!plainObject(field) || !validId(field.id) || ids.has(field.id)) throw new Error('معرّف خانة غير صالح أو مكرر.');
        ids.add(field.id);
        if (!['text','id','email','url','tel','textarea','password'].includes(field.type)) throw new Error('نوع خانة غير مدعوم.');
        return { id: field.id, type: field.type, label: displayString(field.label,100,'اسم الخانة'), required: field.required === true,
          placeholder: displayString(field.placeholder || '',200,'مثال الخانة',true), hint: displayString(field.hint || '',500,'شرح الخانة',true),
          helpImage: media(field.helpImage,'image'), helpAlt: displayString(field.helpAlt || '',500,'شرح صورة المساعدة',true),
          inputMode: ['text','numeric','tel','email','url'].includes(field.inputMode) ? field.inputMode : (field.type === 'id' ? 'numeric' : 'text'),
          maxLength: Number.isInteger(Number(field.maxLength)) && Number(field.maxLength) > 0 && Number(field.maxLength) <= 800 ? Number(field.maxLength) : (field.type === 'id' ? 64 : 800),
          numericOnly: field.numericOnly === true };
      })
    };
    if (result.fields.some(f => f.type === 'password') && !result.securityNote.includes('كلمة')) throw new Error('وضّح استخدام كلمة المرور في وصف الخصوصية لهذه الخدمة.');
    return result;
  }

  /** Optional service guide: features, activation steps, notices, questions and search text. */
  function guide(service) {
    const g = service.guide;
    if (!plainObject(g)) return null;
    const list = (value, max) => Array.isArray(value) ? value.slice(0, max) : [];
    const cards = value => list(value, 20).map(item => ({
      icon: /^[a-z0-9-]{1,40}$/.test(item?.icon || '') ? item.icon : 'check',
      title: displayString(item?.title, 100, 'عنوان في دليل الخدمة'),
      text: displayString(item?.text || '', 400, 'نص في دليل الخدمة', true)
    }));
    return {
      features: cards(g.features),
      steps: list(g.steps, 10).map(step => displayString(step, 400, 'خطوة تفعيل')),
      notices: cards(g.notices),
      faq: list(g.faq, 20).map(item => ({ q: displayString(item?.q, 200, 'سؤال شائع'), a: displayString(item?.a, 800, 'إجابة سؤال شائع') })),
      askFirst: displayString(g.askFirst || '', 200, 'سؤال واتساب', true),
      seoTitle: displayString(g.seoTitle || '', 120, 'عنوان البحث', true),
      seoDescription: displayString(g.seoDescription || '', 300, 'وصف البحث', true)
    };
  }

  const MoxCatalogParser = {
    /**
     * Validates and normalizes the entire catalog data object.
     * @param {Object} raw
     * @returns {Object} Validated catalog
     */
    validate(raw, { deferSizeCheck = false } = {}) {
      if (!plainObject(raw) || raw.schemaVersion !== 1 || !plainObject(raw.settings)) {
        throw new Error('ملف البيانات غير صالح أو لا يتبع بنية متجر MOX.');
      }

      const s = raw.settings;
      const currency = s.currency || 'EGP';
      if (currency !== 'EGP') {
        throw new Error('عملة المتجر يجب أن تكون EGP (جنيه مصري).');
      }

      // Phone normalization
      const whatsapp = normalizePhone(s.whatsapp);
      if (!/^[1-9][0-9]{7,14}$/.test(whatsapp)) {
        throw new Error('رقم واتساب غير صالح. يرجى إدخال الرقم بكود الدولة (مثال: 201012345678).');
      }

      const paymentPhone = String(s.paymentPhone || '').replace(/[^\d]/g, '');
      if (!/^01[0125][0-9]{8}$/.test(paymentPhone)) {
        throw new Error('رقم فودافون كاش غير صالح. يجب أن يكون رقمًا مصريًا يبدأ بـ 010 أو 011 أو 012 أو 015 ويتكون من 11 رقمًا.');
      }

      // Optional InstaPay address
      const instapay = typeof s.instapay === 'string' ? s.instapay.slice(0, 100).trim() : '';

      // Optional working hours
      const workingHours = typeof s.workingHours === 'string' ? s.workingHours.slice(0, 100).trim() : 'متاحون 24 ساعة يوميًا';

      // Facebook validation
      let facebook = requireString(s.facebook || '', 500, 'رابط Facebook', true);
      if (facebook) {
        let u;
        try {
          u = new URL(facebook);
        } catch (_) {
          throw new Error('رابط صفحة Facebook غير صحيح.');
        }
        if (u.protocol !== 'https:' || !['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'www.fb.com'].includes(u.hostname.toLowerCase())) {
          throw new Error('رابط Facebook يجب أن يبدأ بـ https://facebook.com/.');
        }
      }

      // Instagram validation
      let instagram = requireString(s.instagram || '', 500, 'رابط Instagram', true);
      if (instagram) {
        let u;
        try {
          u = new URL(instagram);
        } catch (_) {
          throw new Error('رابط صفحة Instagram غير صحيح.');
        }
        if (u.protocol !== 'https:' || !['instagram.com', 'www.instagram.com', 'instagr.am'].includes(u.hostname.toLowerCase())) {
          throw new Error('رابط Instagram يجب أن يبدأ بـ https://instagram.com/.');
        }
      }

      // TikTok validation
      let tiktok = requireString(s.tiktok || '', 500, 'رابط TikTok', true);
      if (tiktok) {
        let u;
        try {
          u = new URL(tiktok);
        } catch (_) {
          throw new Error('رابط صفحة TikTok غير صحيح.');
        }
        if (u.protocol !== 'https:' || !['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com'].includes(u.hostname.toLowerCase())) {
          throw new Error('رابط TikTok يجب أن يبدأ بـ https://tiktok.com/.');
        }
      }

      // Telegram validation
      let telegram = requireString(s.telegram || '', 500, 'رابط Telegram', true);
      if (telegram) {
        let u;
        try {
          u = new URL(telegram);
        } catch (_) {
          throw new Error('رابط قناة أو حساب Telegram غير صحيح.');
        }
        if (u.protocol !== 'https:' || !['t.me', 'telegram.me'].includes(u.hostname.toLowerCase())) {
          throw new Error('رابط Telegram يجب أن يبدأ بـ https://t.me/.');
        }
      }

      const facebookEnabled = typeof s.facebookEnabled === 'boolean' ? s.facebookEnabled : true;
      const instagramEnabled = typeof s.instagramEnabled === 'boolean' ? s.instagramEnabled : true;
      const tiktokEnabled = typeof s.tiktokEnabled === 'boolean' ? s.tiktokEnabled : true;
      const telegramEnabled = typeof s.telegramEnabled === 'boolean' ? s.telegramEnabled : true;

      const settings = {
        storeName: requireString(s.storeName, 80, 'اسم المتجر'),
        tagline: displayString(s.tagline, 140, 'الجملة التعريفية'),
        whatsapp,
        paymentPhone,
        instapay,
        workingHours,
        facebook,
        facebookEnabled,
        instagram,
        instagramEnabled,
        tiktok,
        tiktokEnabled,
        telegram,
        telegramEnabled,
        announcement: displayString(s.announcement, 180, 'الشريط الإعلاني العلوي'),
        currency: 'EGP'
      };
      settings.siteUrl = requireString(s.siteUrl || '', 500, 'عنوان الموقع', true);
      if (settings.siteUrl) {
        const u = new URL(settings.siteUrl);
        if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) throw new Error('عنوان الموقع يجب أن يكون HTTPS بدون معاملات أو علامات #.');
        settings.siteUrl = u.href.replace(/\/$/, '') + '/';
      }
      settings.stepAudio = [0,1,2].map(i => media(s.stepAudio?.[i], 'audio'));
      settings.logo = media(s.logo || 'assets/logo.png', 'image');
      settings.brandColor = /^#[a-fA-F0-9]{6}$/.test(s.brandColor || '') ? s.brandColor : '#e52d3f';
      // Ad and visitor measurement ids (public by design); strict formats keep them script-safe.
      const pixelId = String(s.metaPixelId || '').trim();
      if (pixelId && !/^\d{8,20}$/.test(pixelId)) throw new Error('رقم Meta Pixel لازم يكون أرقام بس (من 8 لـ 20 رقم).');
      settings.metaPixelId = pixelId;
      const gaId = String(s.ga4Id || '').trim().toUpperCase();
      if (gaId && !/^G-[A-Z0-9]{4,16}$/.test(gaId)) throw new Error('كود Google Analytics لازم يبدأ بـ G- (مثال: G-AB12CD34EF).');
      settings.ga4Id = gaId;
      settings.promoCodes = root.MoxPromo ? root.MoxPromo.normalizeList(s.promoCodes) : [];
      settings.content = {};
      for (const [key, value] of Object.entries(s.content || {})) {
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(key) || Object.keys(settings.content).length >= 300) throw new Error('مفتاح محتوى غير صالح.');
        settings.content[key] = displayString(value, 2000, 'نص الواجهة', true);
      }
      settings.trustBadges = (s.trustBadges || root.MoxConfig?.TRUST_BADGES || []).slice(0,8).map(b => ({icon: String(b.icon || 'shield').slice(0,40), title:displayString(b.title,100,'عنوان الثقة'), desc:displayString(b.desc,500,'وصف الثقة')}));
      settings.sectionVisibility = {};
      const knownComponents = ['home','collections','picks','trust','catalog','payments','how','testimonials','faq', 'header', 'announcement', 'audioIntro', 'cartButton', 'themeToggle', 'heroSearches', 'heroTags', 'heroFeature', 'stageMiniOffers', 'catalogToolbar', 'categoryTabs', 'discoveryPlay', 'customBanner', 'footer', 'dlgVoice', 'dlgQuote'];
      for (const id of knownComponents) settings.sectionVisibility[id] = s.sectionVisibility?.[id] !== false;

      // Studio layout, dimensions, gaps and scaling
      settings.layout = {
        siteScale: typeof s.layout?.siteScale === 'string' && /^(85|90|95|100|105|110|115|120)%$/.test(s.layout.siteScale) ? s.layout.siteScale : '100%',
        containerMax: typeof s.layout?.containerMax === 'string' && /^(1100px|1200px|1320px|1440px|1600px|100%)$/.test(s.layout.containerMax) ? s.layout.containerMax : '1200px',
        gridCols: typeof s.layout?.gridCols === 'string' && /^(auto|2|3|4)$/.test(s.layout.gridCols) ? s.layout.gridCols : '3',
        cardGap: typeof s.layout?.cardGap === 'string' && /^(10px|16px|20px|28px|36px)$/.test(s.layout.cardGap) ? s.layout.cardGap : '20px',
        sectionGap: typeof s.layout?.sectionGap === 'string' && /^(32px|56px|80px|110px)$/.test(s.layout.sectionGap) ? s.layout.sectionGap : '56px',
        cardPadding: typeof s.layout?.cardPadding === 'string' && /^(12px|18px|24px|30px)$/.test(s.layout.cardPadding) ? s.layout.cardPadding : '18px',
        cardRadius: typeof s.layout?.cardRadius === 'string' && /^(4px|10px|16px|24px|32px)$/.test(s.layout.cardRadius) ? s.layout.cardRadius : '16px',
        headingAlign: typeof s.layout?.headingAlign === 'string' && /^(right|center|left)$/.test(s.layout.headingAlign) ? s.layout.headingAlign : 'right',
        heroAlign: typeof s.layout?.heroAlign === 'string' && /^(right|center)$/.test(s.layout.heroAlign) ? s.layout.heroAlign : 'right'
      };

      // Homepage section ordering
      const validSections = ['home','collections','picks','trust','catalog','payments','how','testimonials','faq'];
      settings.sectionOrder = Array.isArray(s.sectionOrder)
        ? [...new Set(s.sectionOrder.filter(id => validSections.includes(id)))]
        : validSections;
      for (const id of validSections) {
        if (!settings.sectionOrder.includes(id)) settings.sectionOrder.push(id);
      }

      // Validate Categories
      if (!Array.isArray(raw.categories) || raw.categories.length < 1 || raw.categories.length > 30) {
        throw new Error('يجب أن يحتوي المتجر على قسم واحد على الأقل، وبحد أقصى 30 قسمًا.');
      }

      const iconNames = root.MoxConfig?.ICON_NAMES || new Set();
      const colorNames = root.MoxConfig?.COLORS || new Set(['red', 'gold', 'blue', 'green', 'orange', 'dark']);

      const categoryIds = new Set();
      const categories = raw.categories.map(c => {
        if (!plainObject(c) || !validId(c.id) || categoryIds.has(c.id)) {
          throw new Error(`قسم غير صالح أو مكرر: ${c?.id || 'بدون معرّف'}`);
        }
        categoryIds.add(c.id);
        const icon = iconNames.has(c.icon) ? c.icon : 'globe';
        return {
          id: c.id,
          name: displayString(c.name, 80, 'اسم القسم'),
          icon
        };
      });

      // Validate Services
      if (!Array.isArray(raw.services) || raw.services.length > 500) {
        throw new Error('قائمة الخدمات غير صالحة أو تجاوزت الحد الأقصى (500 خدمة).');
      }

      let totalPlanCount = 0;
      const serviceIds = new Set();
      const services = raw.services.map(service => {
        if (!plainObject(service) || !validId(service.id) || serviceIds.has(service.id)) {
          throw new Error(`معرّف خدمة غير صالح أو مكرر: ${service?.id}`);
        }
        serviceIds.add(service.id);

        if (!categoryIds.has(service.category)) {
          throw new Error(`الخدمة "${service.name}" مرتبطة بقسم غير موجود (${service.category}).`);
        }

        const icon = iconNames.has(service.icon) ? service.icon : 'globe';
        const color = colorNames.has(service.color) ? service.color : 'red';

        if (typeof service.visible !== 'boolean' || typeof service.featured !== 'boolean') {
          throw new Error(`حالة الظهور أو التمييز للخدمة "${service.name}" غير صالحة.`);
        }

        const notes = Array.isArray(service.notes)
          ? service.notes.slice(0, 30).map(n => displayString(n, 500, 'شروط الخدمة'))
          : [];

        // Validate Plans / Offers
        const plans = Array.isArray(service.plans) ? service.plans : [];
        if (plans.length > 300) {
          throw new Error(`عدد عروض الخدمة "${service.name}" كبير جدًا.`);
        }

        const planIds = new Set();
        const validPlans = plans.map(plan => {
          if (!plainObject(plan) || !validId(plan.id) || planIds.has(plan.id)) {
            throw new Error(`معرّف عرض غير صالح أو مكرر في خدمة "${service.name}".`);
          }
          planIds.add(plan.id);

          const price = Number(plan.price);
          if (!Number.isFinite(price) || price <= 0 || price > 10000000) {
            throw new Error(`سعر العرض "${plan.label}" غير صالح (يجب أن يكون رقمًا أكبر من الصفر).`);
          }

          // Optional originalPrice for discount strikethrough
          let originalPrice = null;
          if (plan.originalPrice !== undefined && plan.originalPrice !== null && plan.originalPrice !== '') {
            const num = Number(plan.originalPrice);
            if (Number.isFinite(num) && num > price) {
              originalPrice = Math.round(num * 100) / 100;
            }
          }

          totalPlanCount++;
          return {
            id: plan.id,
            label: displayString(plan.label, 150, 'اسم العرض'),
            price: Math.round(price * 100) / 100,
            originalPrice,
            group: displayString(plan.group || 'العروض', 80, 'مجموعة العرض'),
            note: displayString(plan.note || '', 500, 'ملاحظة العرض', true),
            details: {
              accountType: displayString(plan.details?.accountType || notes.find(n => /الحساب مشترك|ملف مشاهدة داخل حساب مشترك/.test(n))?.slice(0,100) || '', 100, 'نوع الحساب', true),
              duration: displayString(plan.details?.duration || (/شهر|شهور|سنة|سنوي|أسبوع|يوم/.test(plan.label) ? plan.label.slice(0,100) : ''), 100, 'مدة العرض', true),
              devices: displayString(plan.details?.devices || notes.find(n => /جهاز/.test(n))?.slice(0,100) || '', 100, 'الأجهزة', true),
              activation: displayString(plan.details?.activation || '', 300, 'طريقة التفعيل', true),
              delivery: displayString(plan.details?.delivery || '', 150, 'موعد التنفيذ', true),
              compensation: displayString(plan.details?.compensation || '', 500, 'التعويض', true)
            },
            available: typeof plan.available === 'boolean' ? plan.available : true,
            // Sold under this service but a different product (Google One storage under Gemini): it never sets the "from" price.
            ...(plan.excludeFromStartingPrice === true ? { excludeFromStartingPrice: true } : {})
          };
        });

        // Optional custom keywords / aliases for search
        const aliases = typeof service.aliases === 'string'
          ? service.aliases.slice(0, 400).trim()
          : '';

        // Optional promotional badge
        const badge = typeof service.badge === 'string'
          ? service.badge.slice(0, 50).trim()
          : '';

        // Safe Image handling
        const sourceImage = root.MoxImage
          ? root.MoxImage.sanitizeUrl(service.image)
          : (typeof service.image === 'string' ? service.image.trim() : '');

        const sourceMobileImage = root.MoxImage
          ? root.MoxImage.sanitizeUrl(service.mobileImage)
          : (typeof service.mobileImage === 'string' ? service.mobileImage.trim() : '');

        const image = root.MoxServiceArt?.upgrade?.(sourceImage, service.id) ?? sourceImage;
        const mobileImage = root.MoxServiceArt?.upgrade?.(sourceMobileImage, service.id) ?? sourceMobileImage;

        const serviceGuide = guide(service);

        return {
          id: service.id,
          name: serviceName(service),
          category: service.category,
          description: displayString(service.description, 500, 'وصف الخدمة'),
          mark: requireString(service.mark || 'MOX', 20, 'شعار البطاقة'),
          icon,
          color,
          image: image || root.MoxServiceArt?.desktop(service.id) || '',
          mobileImage: mobileImage || (!image ? root.MoxServiceArt?.mobile(service.id) : '') || '',
          mobileShowWordmark: service.mobileShowWordmark === true || (service.mobileShowWordmark !== false && Boolean(image || mobileImage) && ![image,mobileImage].some(url => /^assets\/services-(?:v1|glass-v2)\//.test(url))),
          aliases,
          badge,
          plans: validPlans,
          fulfillment: fulfillment(service),
          available: service.available !== false,
          status: service.status === 'unavailable' ? 'unavailable' : (service.visible ? 'visible' : 'hidden'),
          notes,
          ...(serviceGuide ? { guide: serviceGuide } : {}),
          featured: service.featured,
          visible: service.visible
        };
      });

      // Validate Payment Methods (Dynamic System)
      let rawPaymentMethods = raw.paymentMethods;
      if (!Array.isArray(rawPaymentMethods)) {
        // Backward-compatibility synthesis for catalogs or backups missing paymentMethods
        rawPaymentMethods = [
          {
            id: 'vodafone-cash',
            name: 'فودافون كاش',
            number: settings.paymentPhone || '01064870491',
            accountName: 'MOX STORE',
            link: '',
            description: 'تحويل كاش إلى المحفظة مباشرة من أي محفظة إلكترونية.',
            icon: 'wallet-cards',
            enabled: true
          },
          {
            id: 'instapay',
            name: 'إنستاباي (InstaPay)',
            number: settings.instapay || 'mostafakhamis80@instapay',
            accountName: 'MOX STORE',
            link: '',
            description: 'تحويل لحظي فوري لكافة البنوك المصرية والمحافظ الإلكترونية.',
            icon: 'credit-card',
            enabled: Boolean(settings.instapay)
          },
          {
            id: 'telda',
            name: 'تيلدا (Telda)',
            number: settings.paymentPhone || '01064870491',
            accountName: '@mostafakhamis81',
            link: 'https://telda.me/mostafakhamis81',
            description: 'تحويل فوري وسريع عبر تطبيق تيلدا (Telda).',
            icon: 'smartphone',
            enabled: true
          }
        ];
      }

      if (rawPaymentMethods.length > 30) {
        throw new Error('قائمة طرق الدفع تجاوزت الحد الأقصى المسموح (30 وسيلة).');
      }

      const pmIds = new Set();
      const paymentMethods = rawPaymentMethods.map(pm => {
        if (!plainObject(pm) || !validId(pm.id) || pmIds.has(pm.id)) {
          throw new Error(`معرّف وسيلة دفع غير صالح أو مكرر: ${pm?.id || 'بدون معرّف'}`);
        }
        pmIds.add(pm.id);

        const icon = iconNames.has(pm.icon) ? pm.icon : 'wallet-cards';

        let link = requireString(pm.link || '', 500, 'رابط الدفع', true);
        if (link) {
          try {
            const u = new URL(link);
            if (!['http:', 'https:'].includes(u.protocol)) {
              throw new Error();
            }
          } catch (_) {
            throw new Error(`رابط الدفع غير صالح في وسيلة "${pm.name || pm.id}".`);
          }
        }

        return {
          id: pm.id,
          name: requireString(pm.name, 80, 'اسم وسيلة الدفع'),
          number: requireString(pm.number, 80, 'رقم أو معرّف الدفع'),
          accountName: requireString(pm.accountName || '', 80, 'اسم صاحب الحساب', true),
          link,
          description: displayString(pm.description || '', 300, 'وصف وسيلة الدفع', true),
          icon,
          enabled: typeof pm.enabled === 'boolean' ? pm.enabled : true
        };
      });

      // Bidirectional sync: keep settings.paymentPhone and settings.instapay in sync with primary methods
      const vodafoneMethod = paymentMethods.find(m => m.id === 'vodafone-cash' || m.id.includes('vodafone'));
      if (vodafoneMethod) {
        if (settings.paymentPhone && vodafoneMethod.number !== settings.paymentPhone) {
          vodafoneMethod.number = settings.paymentPhone;
        } else if (vodafoneMethod.number && /^01[0125][0-9]{8}$/.test(vodafoneMethod.number.replace(/[^\d]/g, ''))) {
          settings.paymentPhone = vodafoneMethod.number.replace(/[^\d]/g, '');
        }
      }
      const instapayMethod = paymentMethods.find(m => m.id === 'instapay' || m.id.includes('insta'));
      if (instapayMethod) {
        if (settings.instapay && instapayMethod.number !== settings.instapay) {
          instapayMethod.number = settings.instapay;
        } else if (instapayMethod.number) {
          settings.instapay = instapayMethod.number;
        }
      }

      const updatedAt = requireString(raw.updatedAt || new Date().toISOString(), 50, 'تاريخ التحديث');
      if (!Number.isFinite(Date.parse(updatedAt))) {
        throw new Error('تاريخ التحديث غير صالح.');
      }

      // Validate & Normalize Dynamic Featured Card
      let featuredCard = null;
      if (raw.featuredCard && plainObject(raw.featuredCard)) {
        const fc = raw.featuredCard;
        const icon = typeof fc.icon === 'string' && iconNames.has(fc.icon) ? fc.icon : 'gamepad-2';
        const allowedThemes = ['red', 'purple', 'blue', 'emerald', 'amber', 'dark'];
        const theme = typeof fc.theme === 'string' && allowedThemes.includes(fc.theme) ? fc.theme : 'red';

        featuredCard = {
          enabled: typeof fc.enabled === 'boolean' ? fc.enabled : true,
          size: ['compact', 'standard', 'large'].includes(fc.size) ? fc.size : 'standard',
          widthPercent: typeof fc.widthPercent === 'number' && Number.isFinite(fc.widthPercent) ? Math.min(100, Math.max(60, Math.round(fc.widthPercent))) : 100,
          badge: displayString(fc.badge || 'الأكثر طلبًا', 40, 'شارة البطاقة المميزة', true),
          icon,
          titleLine1: displayString(fc.titleLine1 || 'PLAY MORE', 60, 'السطر الأول للعنوان', true),
          titleLine2: displayString(fc.titleLine2 || 'WITH MOX.', 60, 'السطر الثاني للعنوان', true),
          description: displayString(fc.description || '', 250, 'وصف البطاقة المميزة', true),
          serviceId: typeof fc.serviceId === 'string' ? fc.serviceId.trim() : '',
          planId: typeof fc.planId === 'string' ? fc.planId.trim() : '',
          offerQuantity: displayString(fc.offerQuantity || '', 60, 'كمية أو مسمى العرض', true),
          offerPrice: requireString(fc.offerPrice || '', 60, 'سعر العرض المميز', true),
          buttonText: displayString(fc.buttonText || 'اكتشف العروض', 60, 'نص زر الطلب', true),
          theme,
          tagline: displayString(fc.tagline || 'MOX / FEATURED', 40, 'العلامة السفلية للبطاقة', true)
        };
      } else {
        featuredCard = {
          enabled: true,
          size: 'standard',
          widthPercent: 100,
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
      }

      const data = {
        schemaVersion: 1,
        updatedAt,
        settings,
        categories,
        paymentMethods,
        services,
        featuredCard
      };

      const maxBytes = root.MoxConfig?.MAX_BYTES || 800000;
      if (!deferSizeCheck && new TextEncoder().encode(JSON.stringify(data)).length > maxBytes) {
        throw new Error('حجم ملف البيانات الإجمالي كبير جدًا. يرجى تقليل حجم الصور المرفوعة أو عدد العروض.');
      }

      return data;
    },

    /**
     * Parses raw catalog.js source code.
     * @param {string} source
     * @returns {Object} Validated catalog
     */
    parse(source) {
      if (typeof source !== 'string') {
        throw new Error('محتوى ملف البيانات غير صالح.');
      }
      const maxBytes = root.MoxConfig?.MAX_BYTES || 800000;
      if (new TextEncoder().encode(source).length > maxBytes) {
        throw new Error('ملف البيانات أكبر من الحد الأقصى المسموح.');
      }

      const match = source.trim().match(/^window\.(?:MOX|KENO)_CATALOG\s*=\s*([\s\S]+);$/);
      if (!match) {
        throw new Error('صيغة ملف catalog.js غير متوافقة مع متجر MOX.');
      }

      let raw;
      try {
        raw = JSON.parse(match[1]);
      } catch (_) {
        throw new Error('تعذّر تحليل بيانات JSON من ملف الأسعار.');
      }

      return this.validate(raw);
    },

    /**
     * Serializes catalog object to a clean JavaScript string for catalog.js.
     * @param {Object} data
     * @returns {string} File content
     */
    serialize(data) {
      const validated = this.validate(data);
      const jsonString = JSON.stringify(validated, null, 2)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');

      return `window.MOX_CATALOG = ${jsonString};\n`;
    }
  };

  root.MoxCatalogParser = MoxCatalogParser;
})(typeof window !== 'undefined' ? window : this);
