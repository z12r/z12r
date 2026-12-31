# ZZUE Party — Discord Activity

## الحالة والميزات

هذا هو مشروع Activity الخاص بتطبيق Discord الموجود `zzue Bot`. خدمة Render الحالية مرتبطة على `https://zzue-activity.onrender.com`، ويستجيب فحص الصحة `/api/health` مع `discordConfigured: true`. كما أن URL Mapping في Developer Portal موجّه إلى هذا النطاق. نشر الكود المحدّث واكتمال نشر Render يجب التحقق منهما بعد دفع التغييرات؛ واستجابة health لا تثبت وحدها أن فتح Activity واللعب داخل عميل Discord قد اختُبرا.

تضم النسخة الحالية عشر ألعاب، وستة بنوك معلومات، في كل بنك 1,000 سؤال فريد من أربعة خيارات. يمنع منطق الغرفة إعادة السؤال إلى أن ينفد البنك. تشمل التغييرات أيضًا الطرد من الغرفة بواسطة المضيف، تحسين استجابة واجهة الجوال، وزيادة ألوان سباق ردة الفعل، مع حذف Connect Four.

## التصميم الحالي

الهوية البصرية الحالية هي «البنفسجي المستقبلي»: خلفية ليلية بنفسجية بتوهج سماوي ووردي، بطاقات زجاجية بأحجام Bento مع بطاقة مميزة كبيرة، شريط علوي عائم، وقائمة سفلية عائمة (الرئيسية، الألعاب، اللاعبون، الدردشة).

## التحقق المنفّذ قبل النشر

- اختبارات الخادم: 9/9 ناجحة، وتشمل كتالوج الألعاب، تفرد الأسئلة، الطرد، والتحقق من هوية Discord.
- بناء Vite للإنتاج ناجح.
- تم تثبيت `zod@4.6.6` عبر `overrides` مع الإبقاء على `@discord/embedded-app-sdk` 2.5.0. نجح بناء العميل وتحميل وحدة SDK، وأظهر `npm audit --omit=dev` صفر ثغرات في العميل والخادم.
- هذه الفحوص لا تغني عن فتح Activity فعليًا في Discord واختبار تسجيل الدخول واللعب الجماعي.

## المتطلبات

يلزم Node.js حديث متوافق مع Vite 6، وبيانات تطبيق Discord الموجود الذي تملكه أو لديك تفويض باستخدامه. لا ينشئ هذا المشروع تطبيقًا أو Bot جديدًا.

## إعداد الأسرار بأمان

1. انسخ `.env.example` إلى `.env` عند التشغيل المحلي.
2. ضع `DISCORD_CLIENT_ID` و`DISCORD_CLIENT_SECRET` محليًا فقط أو في إعدادات البيئة الخاصة بمضيف الخدمة.
3. لا تضع الأسرار في Git أو ملفات المثال أو سجلات الأوامر أو متغيرات `VITE_` التي تصل إلى المتصفح.
4. لا تعِد ضبط Client Secret لمجرد أنه غير محفوظ محليًا؛ تدويره قد يعطل تكاملات قائمة. نسّق أي تغيير مع مالك التطبيق ومشغلي الخدمات المتأثرة.

## التشغيل المحلي على Windows

من مجلد المشروع:

```bat
npm run install:all
npm run build
npm start
```

المشغّل `start-zzue-activity.bat` يستطيع اختيار Node محمول داخل المشروع أو نسخة Node من `PATH`. المنفذ الافتراضي 3001 حسب إعدادات المشروع؛ راجع `.env` وسجل الخادم إذا تغيّر. نجاح `localhost` يعني أن الخادم المحلي استجاب فقط.

للاختبار المؤقت لوصول HTTPS المحلي، وبعد تشغيل الخادم، يمكن استعمال Cloudflare Quick Tunnel:

```bat
cloudflared tunnel --url http://localhost:3001
```

رابط Quick Tunnel مؤقت ومتغير ومتاح عبر الإنترنت لمن يملكه؛ لا تستخدمه كاستضافة إنتاجية أو حماية للمصادقة. راجع [توثيق Cloudflare الرسمي](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

## نشر واختبار Activity

تستخدم الخدمة الحالية Render مع Docker، وتُبنى تلقائيًا من فرع `zzue-activity` في المستودع المرتبط. بعد كل نشر، تحقّق من نجاح Render ثم افحص `https://zzue-activity.onrender.com/api/health`. بعد ذلك افتح Activity من تطبيق Discord واختبر تسجيل الدخول، إنشاء غرفة، انضمام مستخدم ثانٍ، إعادة التحميل وانقطاع الاتصال، والطرد. لا تُعلن اكتمال اختبار القبول قبل نجاح هذه الخطوات داخل Discord.

استخدم إعدادات Activities وURL Mappings في [Discord Developer Portal](https://discord.com/developers/applications) ووثائق [Discord OAuth2](https://discord.com/developers/docs/topics/oauth2) و[Discord Activities](https://discord.com/developers/docs/activities/overview) و[Embedded App SDK](https://discord.com/developers/docs/activities/embedded-app-sdk). لا تفترض Redirect URI أو URL Mapping غير موجود في إعداد التطبيق الفعلي.

## مصادر إضافية

- [Node.js](https://nodejs.org/)
- [إرشاد Zod الأمني GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)
- [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

## لوحة الصدارة الدائمة (Neon Postgres)

بدون قاعدة بيانات تُحفظ الصدارة في ملف على قرص Render المؤقت وتتصفر مع كل نشر أو إعادة تشغيل. لجعلها دائمة:

1. أنشئ حسابًا مجانيًا في [Neon](https://neon.tech) وأنشئ مشروع Postgres جديدًا (الخطة المجانية تكفي).
2. انسخ رابط الاتصال (Connection string) من لوحة Neon — يبدأ بـ `postgresql://`.
3. في Render: افتح خدمة `zzue-activity` ثم **Environment** وأضف متغيرًا باسم `DATABASE_URL` وقيمته رابط الاتصال، ثم احفظ وأعد النشر (Deploy).
4. بعد النشر افتح `https://zzue-activity.onrender.com/api/health` وتأكد أن `leaderboardPersistent` صارت `true`. الجداول (`leaderboard_entries` و`leaderboard_matches`) تُنشأ تلقائيًا عند أول استخدام.

لا تضع رابط الاتصال في Git أو في المحادثات أبدًا؛ مكانه الوحيد إعدادات بيئة Render (أو `.env` المحلي).
