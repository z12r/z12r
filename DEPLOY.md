# نشر ZZUE Activity الدائم على Render

الحزمة جاهزة: Dockerfile + render.yaml + railway.json

## خطواتك (دقيقتان)
1. أنشئ مستودعاً جديداً على GitHub باسم zzue-activity وارفع هذه الملفات إليه
   (أو ارفع هذا المجلد كاملاً: من GitHub اضغط New repository ثم upload files).
2. افتح https://dashboard.render.com/register وسجّل بحساب GitHub نفسه.
3. New + -> Blueprint -> اختر مستودع zzue-activity -> سيقرأ render.yaml تلقائياً.
4. Deploy. ستحصل على رابط دائم https://zzue-activity.onrender.com
5. (اختياري لربط Discord لاحقاً) في Render > Environment أضف DISCORD_CLIENT_ID و DISCORD_CLIENT_SECRET من Developer Portal.

## حدود الخطة المجانية
- ينام بعد 15 دقيقة بدون زيارات، ويستيقظ خلال ~دقيقة عند أول زيارة.
- 750 ساعة/شهر مجانية. بدون قاعدة بيانات: كل بيانات الغرف في الذاكرة، وتنتهي عند النوم/إعادة التشغيل (طبيعي للعبة).
- رابط دائم ثابت، HTTPS مجاني من Render.

## ربط Discord لاحقاً
في Developer Portal > تطبيقك > Activities > URL Mappings:
  /.proxy -> https://zzue-activity.onrender.com
ثم أعد تفعيل Environment vars أعلاه.

## ظهور زر Launch على الكمبيوتر (Desktop/Web)

زر **Launch** هو أمر Entry Point من نوع 4 يُنشئه Discord تلقائياً عند
تفعيل Activities في Developer Portal، ولا يُضاف من كود البوت. إذا ظهر
الـ Activity على الجوال ولم يظهر Launch على الكمبيوتر، فالسبب غالباً
أحد التالي:

1. في Developer Portal > تطبيق ZZUE > Activities > Settings:
   - فعّل **Enable Activities**.
   - في **Supported Platforms** علّم: Desktop و Web و Android و iOS.
     بدون علامة المنصة لا يظهر النشاط على تلك المنصة أصلاً.
   - احفظ التغييرات (Save Changes).
2. في Discord على الكمبيوتر:
   - User Settings (الترس) > Advanced > فعّل **Developer Mode**.
   - ادخل قناة صوتية ثم افتح Activity Shelf (زر الصاروخ) أو App Launcher
     وابحث باسم التطبيق. الـ Activities قيد التطوير تظهر فقط لحساب مالك
     التطبيق/أعضاء الفريق على المنصات المفعّلة.
3. في القناة الصوتية يجب أن يكون لديك إذن **Use External Apps**
   (اتصال بالتطبيقات الخارجية) لفتح الـ Activity.

### إذا حُذف أمر Launch أو استُبدل بأوامر البوت

البوت في فرع `main` الحالي هو self-bot لتطبيق آخر ولا يملك هذا التطبيق،
لذا لا تلمس `main`. لاستعادة أمر Launch لتطبيق ZZUE فقط، شغّل من مجلد
المشروع بتوكن بوت ZZUE الحقيقي (لا توكن الـ self-bot):

```
DISCORD_BOT_TOKEN=... DISCORD_CLIENT_ID=1566764007904518144 npm run ensure-launch
```

السكربت يفحص أوامر التطبيق أولاً: إن وُجد أمر نوع 4 يكتفي بالإبلاغ،
وإن غاب ينشئه بـ handler 2 (Discord يفتح النشاط تلقائياً). لا تضع التوكن
في أي ملف مرفوع على GitHub.
