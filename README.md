# ZZUE Party — Discord Activity (نموذج أولي)

هذا المستودع **نموذج أولي غير متصل حاليًا بتطبيق أو بوت ZZUE**. وجود واجهة أو ملفات تشغيل لا يعني أن Activity أصبحت متاحة داخل Discord، ولا يعني أن المصادقة أو اللعب الجماعي يعملان. لم تُختبر هنا مصادقة Discord ولا اللعب الجماعي داخل Discord؛ لذلك يجب اعتبار أي نتيجة محلية أو لقطة شاشة نتيجة تجريبية فقط.

لا تنشئ Bot أو Discord Application جديدًا لهذا المشروع. إذا كان الربط مطلوبًا، فهو يحتاج إلى **Application Client ID وClient Secret موجودين مسبقًا للتطبيق الذي يملكه المستخدم**. لا تكتب الأسرار في Git أو التذاكر أو لقطات الشاشة، ولا تستخدم سرًا تجريبيًا.

## ما الذي يثبته المشروع وما الذي لا يثبته؟

- قد تعرض الواجهة نماذج لألعاب جماعية، لكن هذا الملف لا يثبت أن الألعاب الست، أو المزامنة، أو الدردشة، أو النقاط، أو المتفرجين، أو التكامل الصوتي مكتملة أو متاحة داخل Discord.
- تشغيل الخادم محليًا لا يثبت نجاح Discord OAuth أو Embedded App SDK أو URL Mapping.
- وجود `DISCORD_CLIENT_ID` و`DISCORD_CLIENT_SECRET` في `.env` لا يربط المشروع تلقائيًا بحساب Discord ولا يمنح صلاحية استخدام Activity.
- لم يتم افتراض مسار OAuth Redirect بعينه. يجب استخدام المسارات والـ Redirect URIs التي يطلبها الكود الفعلي وإعدادات Discord الرسمية؛ لا تضف رابطًا عشوائيًا مثل `https://127.0.0.1` ولا تعتبر رابط النفق بديلًا مؤكدًا.
- لم يتم التحقق من أن المشروع يطبق تدفق OAuth، أو يقرأ التوكنات بأمان، أو يستخدم Discord Embedded App SDK بالطريقة المطلوبة. يلزم اختبار مستقل قبل أي استخدام حقيقي.

## المتطلبات

1. Windows مع Node.js LTS عالميًا من [nodejs.org](https://nodejs.org/) **أو** نسخة Node محمولة موضوعة داخل مجلد المشروع. يبحث المشغل عن `node\\node.exe` ثم `nodejs\\node.exe` ثم `tools\\node\\node.exe`، ثم يستخدم Node الموجود في `PATH`.
2. ملف `package.json` وسكربتات المشروع المطلوبة (`install:all` و`build` و`start`) كما يتوقعها المشغل الحالي.
3. تطبيق Discord موجود أصلًا، وبياناته مملوكة لك أو لديك تفويض باستخدامها. لا ينشئ هذا المشروع تطبيقًا أو Bot جديدًا.
4. اختياريًا، [cloudflared](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) لاختبار وصول HTTPS مؤقت من جهازك. هذا ليس استضافة دائمة ولا حماية بحد ذاته.

## إعداد الأسرار بأمان

1. انسخ `.env.example` إلى `.env` يدويًا.
2. افتح [Discord Developer Portal](https://discord.com/developers/applications)، واختر التطبيق الموجود الذي ستستخدمه، واقرأ Client ID وClient Secret من المكان الذي تعرضهما فيه Discord حاليًا.
3. ضع القيم في `.env` محليًا فقط. لا تضع أسرارًا حقيقية في `.env.example` أو المستودع أو سجل الأوامر.
4. **لا تضغط Reset Secret لمجرد أن السر غير محفوظ لديك.** إعادة ضبط Client Secret قد تبطل تكاملات موجودة تعتمد على السر. نسّق تغيير السر مع مالك التطبيق ومشغلي التكاملات، ثم حدّث كل الخدمات المتأثرة واختبرها.
5. لا تشارك ملف `.env`. إذا تسرّب السر، اتبع إجراء Discord لتدويره بعد تقييم أثره على التكاملات الموجودة.

راجع [توثيق OAuth2 الرسمي من Discord](https://discord.com/developers/docs/topics/oauth2) و[توثيق Embedded App SDK الرسمي](https://discord.com/developers/docs/activities/overview) بدل نسخ Redirect URI أو خطوات مصادقة من أمثلة غير رسمية.

## التشغيل المحلي

### عبر Windows launcher

شغّل `start-zzue-activity.bat` من مستكشف الملفات أو من `cmd`. سيقوم المشغل بما يلي فقط:

- الانتقال إلى مجلد المشروع نفسه، حتى لو شُغّل من مجلد آخر.
- اختيار Node محمول معروف داخل المشروع أو Node العالمي.
- التحقق من وجود `package.json` و`.env` وأوامر Node/npm.
- تشغيل `npm run install:all` عند غياب اعتماديات الخادم، ثم التحقق من النتيجة.
- تشغيل `npm run build` عند غياب `client\\dist\\index.html`، ثم التحقق من النتيجة.
- تشغيل `npm start` بعد نجاح الفحوص السابقة؛ لن يدّعي أن Activity اتصلت بـ Discord.

إذا لم يوجد `.env`، سينشئ المشغل نسخة من القالب ويوقف التشغيل حتى تراجعها وتضع القيم محليًا. لن يكتب أي Credential نيابة عنك.

### عبر الطرفية

من مجلد المشروع:

```bat
copy .env.example .env
npm run install:all
npm run build
npm start
```

لا تواصل الخطوة التالية إذا فشل أي أمر. المنفذ الافتراضي هو `3001` حسب القالب، لكن راجع سجل الخادم إذا غيّرته في `.env`. نجاح فتح `http://localhost:3001` يعني أن الخادم المحلي استجاب فقط، وليس أن Discord صادق المستخدم أو فعّل Activity.

## النفق المؤقت والـ HTTPS

للاختبار المحلي فقط، وبعد تشغيل الخادم، يمكن تشغيل Quick Tunnel في نافذة أخرى:

```bat
cloudflared tunnel --url http://localhost:3001
```

سيعطي Cloudflare عادةً رابط `trycloudflare.com` مؤقتًا. وفق [توثيق Cloudflare الرسمي](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)، هذا الرابط مخصص للتجربة، وقد يتغير أو يتوقف، ولا يساوي نطاقًا ثابتًا أو خدمة إنتاجية. تذكّر أن النفق يجعل خدمتك قابلة للوصول من الإنترنت؛ لذلك لا تشغّل بيانات حقيقية، ولا تتركه يعمل بلا مراقبة، ولا تعتبره حماية من المصادقة أو إساءة الاستخدام.

للاستضافة المستمرة تحتاج إلى إعداد نشر وإدارة نطاق ثابت وشهادة HTTPS وضبط وصول ومراقبة ونسخ احتياطية وفق احتياجاتك. لا يضمن هذا المستودع أن النشر على Railway أو Render أو أي مزود آخر سينجح، ولا يجوز افتراض أن إضافة النطاق إلى Discord تكفي وحدها.

## إعداد Discord واختبار Activity

1. اقرأ [Discord Activities overview](https://discord.com/developers/docs/activities/overview) و[Embedded App SDK](https://discord.com/developers/docs/activities/embedded-app-sdk) قبل تعديل إعدادات التطبيق.
2. استخدم التطبيق الموجود فقط، وتحقق من صلاحيات المالك وإعدادات Activities وURL Mappings المطلوبة في Developer Portal. أسماء الحقول وتوفرها قد تتغير؛ اتبع واجهة Discord ووثائقها الحالية.
3. استخدم رابط HTTPS صالحًا ومتاحًا للخدمة عند اختبار Activity. لا تفترض أن `localhost` أو عنوان Quick Tunnel يطابق Redirect URI أو URL Mapping المطلوب.
4. اختبر في بيئة خاصة وبأقل عدد من المستخدمين. **يجب تفعيل أي وضع Demo أو مسار تجريبي صراحةً قبل الاختبار، ويجب ألا يكون عامًا.** لا تُفعّل وضعًا تجريبيًا لمجرد أن الخادم بدأ، ولا تعرض النفق أو التطبيق للعامة.
5. اختبر تسجيل الدخول، فتح Activity، دخول مستخدمين متعددين، انقطاع الاتصال، إعادة التحميل، وتسريب الأسرار كلٌّ على حدة. لا توجد في هذا المستودع نتيجة اختبار موثقة تثبت نجاح هذه المسارات.

## القيود والمخاطر المعروفة

- المشروع prototype غير مربوط حاليًا بــ ZZUE، وDiscord auth وmultiplayer داخل Discord غير مختبرين.
- لا يوجد في هذه التعليمات وعد بأن الألعاب أو ميزاتها الست مكتملة أو تعمل في بيئة Discord.
- اعتماد المشروع على Client Secret داخل خادم يحتاج مراجعة أمنية؛ لا تضعه في كود الواجهة أو متغيرات `VITE_` التي تصل إلى المتصفح.
- Quick Tunnel مؤقت وعام نسبيًا لمن يملك الرابط، وقد يتغير أو ينقطع؛ النطاق الدائم يحتاج إعدادًا وتشغيلًا آمنًا منفصلين.
- فشل DNS أو HTTPS أو CORS أو إعداد Discord أو جدار الحماية قد يمنع Activity رغم نجاح `npm start`.
- لا توجد هنا تعليمات لتجاوز سياسات Discord، ولا ينبغي استخدام المشروع لجمع بيانات المستخدمين دون إشعار وموافقة مناسبة.
- تحقّق من توافق إصدارات Node، تبعيات npm، وإعدادات Discord قبل كل تجربة؛ هذا الملف لا يسجل نتيجة CI أو اختبار قبول.
- نتيجة `npm audit --omit=dev` الحالية: **ثغرتان بدرجة high** عبر `@discord/embedded-app-sdk` و`zod`، ولا يوجد إصلاح تلقائي متاح حاليًا. لا تعتبر نتيجة `npm install` أو البناء نجاحًا أمنيًا؛ يلزم تحديد الإصدارات المتأثرة، تحديثها أو معالجة الخطر يدويًا، ثم إعادة التدقيق قبل أي نشر أو استخدام عام.
- إذا كان `ENABLE_BROWSER_DEMO` موجودًا في `.env`، اجعله `false` وأوقف أي Demo قبل تشغيل Quick Tunnel أو أي رابط عام. لا تفتح Demo للعامة؛ المشغل لا يمنح حماية أو مصادقة.

## المصادر الرسمية

- [Discord Developer Portal](https://discord.com/developers/applications)
- [Discord OAuth2](https://discord.com/developers/docs/topics/oauth2)
- [Discord Activities overview](https://discord.com/developers/docs/activities/overview)
- [Discord Embedded App SDK](https://discord.com/developers/docs/activities/embedded-app-sdk)
- [Node.js](https://nodejs.org/)
- [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

هذه الوثيقة لا تدّعي أن أي خطوة خارج تشغيل الخادم المحلي قد اكتملت؛ سجّل نتائج الاختبار الفعلية قبل إعلان الجاهزية.
