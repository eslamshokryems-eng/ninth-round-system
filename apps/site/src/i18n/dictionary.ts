export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

export interface Dictionary {
  nav: {
    about: string;
    programs: string;
    coaches: string;
    classes: string;
    contact: string;
    shop: string;
    bookTrial: string;
    staffLogin: string;
  };
  hero: {
    kicker: string;
    headline: string;
    sub: string;
    ctaPrimary: string;
    ctaSecondary: string;
    imageAlt: string;
  };
  why: {
    heading: string;
    body: string;
    pillars: { title: string; body: string }[];
  };
  howItWorks: {
    heading: string;
    body: string;
    stations: string;
    eyebrow: string;
  };
  theSession: {
    heading: string;
    body: string;
    items: { title: string; body: string }[];
  };
  schedule: {
    heading: string;
    sub: string;
    circuitLabel: string;
    classesLabel: string;
    seeAll: string;
  };
  programs: {
    heading: string;
    seeAll: string;
    pageTitle: string;
    pageDescription: string;
  };
  coaches: {
    heading: string;
    seeAll: string;
    pageTitle: string;
    pageDescription: string;
  };
  trialCta: {
    heading: string;
    body: string;
    cta: string;
  };
  location: {
    heading: string;
    contactHeading: string;
    whatsapp: string;
    phone: string;
    getDirections: string;
  };
  footer: {
    tagline: string;
    navigate: string;
    contact: string;
    rights: string;
  };
  whatsappSticky: string;
  founder: {
    eyebrow: string;
    headline: string;
    name: string;
    title: string;
    paragraphs: string[];
    experienceStat: string;
    credentialsHeading: string;
    imageAlt: string;
  };
  pages: {
    about: { title: string; description: string; paragraphs: string[] };
    classes: {
      title: string;
      description: string;
      scheduleHeading: string;
      openHours: string;
      openHoursValue: string;
      classesHeading: string;
      classesValue: string;
      confirmNote: string;
      whatsappCta: string;
    };
    contact: { title: string; description: string; social: string; hoursHeading: string };
    trial: { title: string; description: string; formName: string; formPhone: string; formProgram: string; formDate: string; formTime: string; formNotes: string; formSubmit: string; successTitle: string; successBody: string;
      successWhatsapp: string; sending: string; errorInvalid: string; errorFailed: string;
      errorBot: string; draftNotice: string; draftClear: string };
  };
  shop: {
    pageTitle: string;
    pageDescription: string;
    hero: { kicker: string; headline: string; sub: string };
    sampleNotice: string;
    categoriesHeading: string;
    featuredHeading: string;
    newArrivalsHeading: string;
    merchHeading: string;
    allCategories: string;
    categories: { boxing: string; apparel: string; accessories: string; trainingGear: string; merch: string };
    categoryComingSoon: string;
    badge: { new: string; bestSeller: string; limited: string };
    priceComingSoon: string;
    available: string;
    unavailable: string;
    viewProduct: string;
    backToShop: string;
    imageComingSoon: string;
    product: {
      category: string;
      description: string;
      size: string;
      color: string;
      quantity: string;
      availability: string;
      addToCart: string;
      addedToCart: string;
      whatsappOrder: string;
    };
    cart: {
      heading: string;
      subtotal: string;
      total: string;
      items: string;
      clear: string;
      remove: string;
      empty: string;
      continueShopping: string;
      checkoutWhatsapp: string;
      priceUnknownNotice: string;
    };
    empty: {
      noProducts: string;
      productUnavailable: string;
      emptyCart: string;
      failedLoading: string;
    };
    whatsappMessage: {
      title: string;
      product: string;
      variant: string;
      quantity: string;
      total: string;
      confirmLine: string;
    };
  };
}

export const dictionaries: Record<Locale, Dictionary> = {
  en: {
    nav: {
      about: "About",
      programs: "Programs",
      coaches: "Coaches",
      classes: "Classes",
      contact: "Contact",
      shop: "Shop",
      bookTrial: "Book a Free Trial",
      staffLogin: "Staff Login",
    },
    hero: {
      kicker: "Kenpo & Fitness",
      headline: "Train Different.",
      sub: "9 stations · 30 minutes · a coach with you the whole round.",
      ctaPrimary: "Book a Free Trial",
      ctaSecondary: "View Programs",
      imageAlt: "Inside 9th Round — the ring and training floor",
    },
    why: {
      heading: "You don't have to be a pro.",
      body: "You don't have to be a pro. You don't need to have boxed before. 9 stations, 30 minutes, a coach from minute one. We're with you from the start. You're here to learn, not to get hit.",
      pillars: [
        {
          title: "No experience needed",
          body: "You don't have to be a pro. You don't need to have boxed before.",
        },
        {
          title: "A coach every round",
          body: "9 stations, 30 minutes, a coach with you from minute one — not a self-guided circuit.",
        },
        {
          title: "You're here to learn",
          body: "We're with you from the start. You're here to learn, not to get hit.",
        },
      ],
    },
    howItWorks: {
      heading: "How It Works",
      body: "9 stations, 30 minutes of work — 45 with warm-up and cool-down. Boxing, kickboxing, MMA, Kenpo, strength, and cardio. A coach walks every round with you — this isn't a self-guided circuit.",
      stations: "STATIONS",
      eyebrow: "The format",
    },
    theSession: {
      heading: "How The Circuit Works",
      body: "Nine stations, thirty minutes, one pass from start to finish — with a coach at every round.",
      items: [
        {
          title: "Thirty Minutes",
          body: "One full pass through all nine stations, start to finish.",
        },
        {
          title: "Nine Stations, In Order",
          body: "You move from one station to the next in sequence — warm-up through to core.",
        },
        {
          title: "Strike And Strength Together",
          body: "Heavy bag, bear bag, kickboxing and MMA rounds sit alongside strength, coordination, speed ball and core work.",
        },
        {
          title: "Any Starting Point",
          body: "You don't have to be a pro, and you don't need to have boxed before — a coach takes you through your first round.",
        },
      ],
    },
    schedule: {
      heading: "Hours & Classes",
      sub: "The circuit runs on open hours — no booking, no fixed start. Coached classes run at a set time.",
      circuitLabel: "The circuit",
      classesLabel: "Coached classes",
      seeAll: "See full schedule",
    },
    programs: {
      heading: "Programs",
      seeAll: "See all programs",
      pageTitle: "Programs",
      pageDescription: "Boxing, kickboxing, MMA, Kenpo, strength, and cardio at 9th Round.",
    },
    coaches: {
      heading: "Coaches",
      seeAll: "Meet the team",
      pageTitle: "Coaches",
      pageDescription: "The coaches at 9th Round — Kenpo & Fitness.",
    },
    trialCta: {
      heading: "Your First Session Is Free",
      body: "Come as you are. No experience needed. Message us on WhatsApp and we'll get you booked.",
      cta: "Book a Free Trial",
    },
    location: {
      heading: "Location",
      contactHeading: "Contact",
      whatsapp: "WhatsApp",
      phone: "Phone",
      getDirections: "Get Directions",
    },
    footer: {
      tagline: "Train Different. 9 stations, 30 minutes, a coach with you the whole round — boxing, kickboxing, MMA, Kenpo, strength, and cardio.",
      navigate: "Navigate",
      contact: "Contact",
      rights: "All rights reserved.",
    },
    whatsappSticky: "WhatsApp Us",
    founder: {
      eyebrow: "The Founder",
      headline: "Built on Science. Driven by Performance.",
      name: "Islam Shokry",
      title: "Founder & Visionary — 9th Round",
      paragraphs: [
        "I didn't build 9th Round to be just another place to work out.",
        "I built it around a belief that training should be more than exercise. It should be a structured experience that develops physical capability, discipline, confidence, and performance.",
        "My journey in training began in 2007, and over the years I have combined practical coaching experience with an academic foundation in sports science.",
        "I earned a Bachelor of Physical Education in 2008, followed by a Master of Sports Sciences in 2019, focused on physical abilities development and its impact on the skill-related and physiological variables of athletes — alongside professional certification as an ISSA Certified Fitness Trainer.",
        "This combination of science and practical experience became the foundation of 9th Round.",
        "The goal is simple: to create a training system and environment that challenges people, develops their physical abilities, and makes them realize that they are capable of more than they thought.",
        "9th Round is not about simply finishing a workout. It's about becoming better prepared for the next round.",
      ],
      experienceStat: "19+ Years of Training Experience",
      credentialsHeading: "Academic & Professional Credentials",
      imageAlt: "Islam Shokry, Founder of 9th Round",
    },
    pages: {
      about: {
        title: "About",
        description: "About 9th Round — Kenpo & Fitness, founded by Islam Shokry.",
        paragraphs: [
          "9th Round isn't a regular gym. The system here is 9 stations, 30 minutes of work, and a coach with you from the first minute to the last — not a self-guided circuit.",
          "Boxing, kickboxing, MMA, Kenpo, strength, and cardio — all under one roof.",
        ],
      },
      classes: {
        title: "Classes",
        description: "Circuit hours and class schedule at 9th Round.",
        scheduleHeading: "Schedule",
        openHours: "Circuit — Open Hours",
        openHoursValue: "Daily, 12:00 PM – 11:00 PM. No fixed times — walk in whenever suits you.",
        classesHeading: "MMA / Kickboxing Classes",
        classesValue: "Sunday & Tuesday, 9:00 PM",
        confirmNote:
          "Class times can shift around holidays and events — message us to confirm this week before you travel.",
        whatsappCta: "Ask about this week",
      },
      contact: {
        title: "Contact",
        description: "Contact 9th Round — Kenpo & Fitness.",
        social: "Social",
        hoursHeading: "Opening Hours",
      },
      trial: {
        title: "Book a Free Trial",
        description: "Book your free trial session at 9th Round.",
        formName: "Full name",
        formPhone: "Phone",
        formProgram: "Preferred program",
        formDate: "Preferred date",
        formTime: "Preferred time",
        formNotes: "Notes (optional)",
        formSubmit: "Request My Free Trial",
        successTitle: "Got it",
        successBody:
          "This form isn't wired to live booking yet — message us on WhatsApp and we'll confirm.",
        successWhatsapp: "Want a faster confirmation? Message us on WhatsApp",
        sending: "Sending...",
        errorInvalid: "Please check your name and Egyptian mobile number and try again.",
        errorFailed: "Something went wrong and your request wasn't saved. Message us on WhatsApp and we'll book you in.",
        errorBot: "We couldn't verify this request. Message us on WhatsApp and we'll book you in.",
        draftNotice: "We kept what you had typed.",
        draftClear: "Clear",
      },
    },
    shop: {
      pageTitle: "Shop",
      pageDescription: "9th Round Shop — boxing equipment, training gear, and 9th Round branded apparel and merchandise.",
      hero: {
        kicker: "9TH ROUND SHOP",
        headline: "Train Like You Mean It.",
        sub: "Gear built for training, performance, and the 9th Round lifestyle.",
      },
      sampleNotice: "Sample catalog — this is a preview of the shop experience. Real products are coming soon.",
      categoriesHeading: "Categories",
      featuredHeading: "Featured",
      newArrivalsHeading: "New Arrivals",
      merchHeading: "9th Round Merch",
      allCategories: "All",
      categories: {
        boxing: "Boxing",
        apparel: "Apparel",
        accessories: "Accessories",
        trainingGear: "Training Gear",
        merch: "9th Round Merch",
      },
      categoryComingSoon: "More coming soon.",
      badge: { new: "New", bestSeller: "Best Seller", limited: "Limited" },
      priceComingSoon: "Price coming soon",
      available: "Available",
      unavailable: "Currently unavailable",
      viewProduct: "View",
      backToShop: "Back to Shop",
      imageComingSoon: "Product image coming soon",
      product: {
        category: "Category",
        description: "Description",
        size: "Size",
        color: "Color",
        quantity: "Quantity",
        availability: "Availability",
        addToCart: "Add to Cart",
        addedToCart: "Added to cart",
        whatsappOrder: "Order via WhatsApp",
      },
      cart: {
        heading: "Your Cart",
        subtotal: "Subtotal",
        total: "Total",
        items: "items",
        clear: "Clear Cart",
        remove: "Remove",
        empty: "Your cart is empty.",
        continueShopping: "Continue Shopping",
        checkoutWhatsapp: "Order via WhatsApp",
        priceUnknownNotice: "Some items are priced on confirmation — final total will be confirmed on WhatsApp.",
      },
      empty: {
        noProducts: "Products coming soon.",
        productUnavailable: "Currently unavailable.",
        emptyCart: "Your cart is empty.",
        failedLoading: "Something went wrong. Please try again.",
      },
      whatsappMessage: {
        title: "9th Round Shop Order",
        product: "Product:",
        variant: "Variant:",
        quantity: "Quantity:",
        total: "Total:",
        confirmLine: "Please confirm availability and delivery details.",
      },
    },
  },
  ar: {
    nav: {
      about: "عن الجيم",
      programs: "البرامج",
      coaches: "المدربين",
      classes: "المواعيد",
      contact: "تواصل",
      shop: "المتجر",
      bookTrial: "احجز حصة تجريبية",
      staffLogin: "دخول الموظفين",
    },
    hero: {
      kicker: "Kenpo & Fitness",
      headline: "Train Different.",
      sub: "9 محطات · 30 دقيقة · مدرب معاك في كل راوند.",
      ctaPrimary: "احجز حصة تجريبية مجانية",
      ctaSecondary: "شوف البرامج",
      imageAlt: "جوه 9th Round — الرينج وأرضية التدريب",
    },
    why: {
      heading: "مش لازم تكون محترف.",
      body: "مش لازم تكون محترف. مش لازم تكون لعبت بوكس قبل كده. 9 محطات، 30 دقيقة، مدرب من أول دقيقة. إحنا معاك من البداية. إنت جاي تتعلم، مش تتضرب.",
      pillars: [
        {
          title: "مش لازم خبرة",
          body: "مش لازم تكون محترف. مش لازم تكون لعبت بوكس قبل كده.",
        },
        {
          title: "مدرب في كل راوند",
          body: "9 محطات، 30 دقيقة، مدرب معاك من أول دقيقة — مش سيركت لوحدك.",
        },
        {
          title: "إنت جاي تتعلم",
          body: "إحنا معاك من البداية. إنت جاي تتعلم، مش تتضرب.",
        },
      ],
    },
    howItWorks: {
      heading: "إزاي بتشتغل",
      body: "9 محطات، 30 دقيقة شغل — 45 دقيقة بالإحماء والتهدئة. بوكسينج، كيك بوكسينج، MMA، كينبو، قوة، وكارديو. مدرب معاك في كل راوند — مش سيركت لوحدك.",
      stations: "محطات",
      eyebrow: "النظام",
    },
    theSession: {
      heading: "السيركت بيمشي إزاي",
      body: "تسع محطات، تلاتين دقيقة، لفّة واحدة من الأول للآخر — ومدرب معاك في كل راوند.",
      items: [
        {
          title: "تلاتين دقيقة",
          body: "لفّة كاملة على المحطات التسعة، من أول محطة لآخر واحدة.",
        },
        {
          title: "تسع محطات بالترتيب",
          body: "بتتنقل من محطة للي بعدها بالترتيب — من الإحماء لحد البطن.",
        },
        {
          title: "ضرب وقوة مع بعض",
          body: "شكارة تقيلة، بير باج، كيك بوكسينج و MMA جنب القوة والكوردينيشن والسبيد بول والبطن.",
        },
        {
          title: "أي مستوى يقدر يبدأ",
          body: "مش لازم تكون محترف، ومش لازم تكون لعبت بوكس قبل كده — المدرب ماشي معاك من أول راوند.",
        },
      ],
    },
    schedule: {
      heading: "المواعيد والكلاسات",
      sub: "السيركت شغال بمواعيد فتح مفتوحة — مفيش حجز ومفيش معاد ثابت للبداية. الكلاسات بمدرب ليها معاد محدد.",
      circuitLabel: "السيركت",
      classesLabel: "كلاسات بمدرب",
      seeAll: "شوف كل المواعيد",
    },
    programs: {
      heading: "البرامج",
      seeAll: "شوف كل البرامج",
      pageTitle: "البرامج",
      pageDescription: "بوكسينج، كيك بوكسينج، MMA، كينبو، قوة، وكارديو في 9th Round.",
    },
    coaches: {
      heading: "المدربين",
      seeAll: "اعرف الفريق",
      pageTitle: "المدربين",
      pageDescription: "مدربين 9th Round — Kenpo & Fitness.",
    },
    trialCta: {
      heading: "أول حصة مجانًا",
      body: "تعالى زي ما إنت. مش محتاج خبرة قبل كده. ابعتلنا على الواتساب ونحجزلك.",
      cta: "احجز حصة تجريبية مجانية",
    },
    location: {
      heading: "المكان",
      contactHeading: "تواصل",
      whatsapp: "واتساب",
      phone: "تليفون",
      getDirections: "اعرف الاتجاهات",
    },
    footer: {
      tagline: "Train Different. 9 محطات، 30 دقيقة، مدرب معاك في كل راوند — بوكسينج، كيك بوكسينج، MMA، كينبو، قوة، وكارديو.",
      navigate: "روابط",
      contact: "تواصل",
      rights: "كل الحقوق محفوظة.",
    },
    whatsappSticky: "واتساب",
    founder: {
      eyebrow: "المؤسس",
      headline: "مبني على العلم. مدفوع بالأداء.",
      name: "إسلام شكري",
      title: "المؤسس والرؤية وراء 9th Round",
      paragraphs: [
        "لم أؤسس 9th Round ليكون مجرد مكان آخر للتمرين.",
        "أسست 9th Round انطلاقًا من إيمان بأن التدريب يجب أن يكون أكثر من مجرد ممارسة للتمارين؛ يجب أن يكون تجربة منظمة تطور القدرات البدنية، والانضباط، والثقة، والأداء.",
        "بدأت رحلتي في مجال التدريب عام 2007، وعلى مدار السنوات جمعت بين الخبرة العملية في التدريب وبين الدراسة الأكاديمية المتخصصة في علوم الرياضة.",
        "حصلت على بكالوريوس التربية الرياضية عام 2008، ثم ماجستير العلوم الرياضية عام 2019 في تنمية القدرات البدنية وتأثيرها على المتغيرات المهارية والفسيولوجية لدى اللاعبين، إلى جانب حصولي على شهادة Certified Fitness Trainer (CFT) من ISSA.",
        "هذا المزيج بين العلم والخبرة العملية أصبح أحد الأسس التي بُنيت عليها فلسفة 9th Round.",
        "الهدف بسيط: أن نصنع نظامًا وبيئة تدريبية تتحدى الإنسان، وتطور قدراته البدنية، وتجعله يكتشف أنه قادر على الوصول إلى مستوى أعلى مما كان يعتقد.",
        "9th Round ليست مجرد حصة تنتهي. إنها استعداد للجولة القادمة.",
      ],
      experienceStat: "أكتر من 19 سنة خبرة في التدريب",
      credentialsHeading: "المؤهلات العلمية والمهنية",
      imageAlt: "إسلام شكري، مؤسس 9th Round",
    },
    pages: {
      about: {
        title: "عن الجيم",
        description: "عن 9th Round — Kenpo & Fitness، بقيادة المؤسس إسلام شكري.",
        paragraphs: [
          "9th Round مش صالة تمرين عادية. النظام هنا 9 محطات، 30 دقيقة شغل، ومدرب معاك من أول دقيقة لحد الآخر — مش سيركت لوحدك.",
          "بوكسينج، كيك بوكسينج، MMA، كينبو، قوة، وكارديو — كل ده في مكان واحد.",
        ],
      },
      classes: {
        title: "المواعيد",
        description: "مواعيد السيركت والكلاسات في 9th Round.",
        scheduleHeading: "المواعيد",
        openHours: "السيركت — مواعيد الفتح",
        openHoursValue: "كل يوم، من 12 الضهر لـ 11 بالليل. مفيش مواعيد ثابتة — تعالى في أي وقت يناسبك.",
        classesHeading: "كلاسات MMA / كيك بوكسينج",
        classesValue: "الأحد والثلاثاء، 9 مساءً",
        confirmNote: "مواعيد الكلاسات ممكن تتغير في الأعياد والمناسبات — كلمنا نتأكدلك من مواعيد الأسبوع قبل ما تيجي.",
        whatsappCta: "اسأل عن مواعيد الأسبوع",
      },
      contact: {
        title: "تواصل",
        description: "تواصل مع 9th Round — Kenpo & Fitness.",
        social: "سوشيال",
        hoursHeading: "مواعيد الفتح",
      },
      trial: {
        title: "احجز حصة تجريبية مجانية",
        description: "احجز حصتك التجريبية المجانية في 9th Round.",
        formName: "الاسم بالكامل",
        formPhone: "رقم التليفون",
        formProgram: "البرنامج اللي عايزه",
        formDate: "التاريخ المفضل",
        formTime: "الوقت المفضل",
        formNotes: "ملاحظات (اختياري)",
        formSubmit: "اطلب حصتي المجانية",
        successTitle: "تمام",
        successBody: "الفورم ده لسه مش متوصل بنظام الحجز مباشرة — كلمنا على الواتساب وهنأكد معاك.",
        successWhatsapp: "عايز تسرّع التأكيد؟ كلمنا على الواتساب",
        sending: "جاري الإرسال...",
        errorInvalid: "راجع الاسم ورقم الموبايل المصري وجرّب تاني.",
        errorFailed: "حصلت مشكلة وطلبك ماتسجلش. كلمنا على الواتساب وهنحجزلك.",
        errorBot: "مقدرناش نتأكد من الطلب ده. كلمنا على الواتساب وهنحجزلك.",
        draftNotice: "احتفظنا باللي كتبته.",
        draftClear: "امسح",
      },
    },
    shop: {
      pageTitle: "المتجر",
      pageDescription: "متجر 9th Round — معدات بوكس، أدوات تدريب، وملابس وميرتشاندايز 9th Round.",
      hero: {
        kicker: "9TH ROUND SHOP",
        headline: "Train Like You Mean It.",
        sub: "معدات مصممة للتدريب، الأداء، وأسلوب حياة 9th Round.",
      },
      sampleNotice: "كتالوج تجريبي — ده معاينة لتجربة المتجر. المنتجات الحقيقية جاية قريبًا.",
      categoriesHeading: "الفئات",
      featuredHeading: "مميز",
      newArrivalsHeading: "وصل حديثًا",
      merchHeading: "ميرتشاندايز 9th Round",
      allCategories: "الكل",
      categories: {
        boxing: "بوكس",
        apparel: "ملابس",
        accessories: "إكسسوارات",
        trainingGear: "معدات تدريب",
        merch: "ميرتشاندايز 9th Round",
      },
      categoryComingSoon: "المزيد قريبًا.",
      badge: { new: "جديد", bestSeller: "الأكتر مبيعًا", limited: "كمية محدودة" },
      priceComingSoon: "السعر هيتحدد قريبًا",
      available: "متاح",
      unavailable: "مش متاح حاليًا",
      viewProduct: "عرض",
      backToShop: "رجوع للمتجر",
      imageComingSoon: "صورة المنتج هتتضاف قريبًا",
      product: {
        category: "الفئة",
        description: "الوصف",
        size: "المقاس",
        color: "اللون",
        quantity: "الكمية",
        availability: "التوافر",
        addToCart: "أضف للسلة",
        addedToCart: "اتضاف للسلة",
        whatsappOrder: "اطلب عبر واتساب",
      },
      cart: {
        heading: "سلتك",
        subtotal: "الإجمالي الفرعي",
        total: "الإجمالي",
        items: "منتجات",
        clear: "افرغ السلة",
        remove: "إزالة",
        empty: "سلتك فاضية.",
        continueShopping: "كمل تسوق",
        checkoutWhatsapp: "اطلب عبر واتساب",
        priceUnknownNotice: "بعض المنتجات سعرها هيتأكد بعدين — الإجمالي النهائي هيتأكد على الواتساب.",
      },
      empty: {
        noProducts: "المنتجات هتتضاف قريبًا.",
        productUnavailable: "مش متاح حاليًا.",
        emptyCart: "سلتك فاضية.",
        failedLoading: "حصل خطأ. حاول تاني.",
      },
      whatsappMessage: {
        title: "طلب من متجر 9th Round",
        product: "المنتج:",
        variant: "التفاصيل:",
        quantity: "الكمية:",
        total: "الإجمالي:",
        confirmLine: "من فضلك أكد التوافر وتفاصيل التوصيل.",
      },
    },
  },
};
