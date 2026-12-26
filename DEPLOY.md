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
