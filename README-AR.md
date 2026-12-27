# خادم Binance البديل المجاني — Render Frankfurt

## ليه Render
- مجاني من غير بطاقة ائتمان لخدمة الويب المجانية.
- منطقة فرانكفورت ألمانيا، وهي منطقة يقبلها Binance عادة، بعكس أمريكا المحظورة.
- 750 ساعة مجانية شهريًا، تكفي تشغيل شهر كامل تقريبًا.
- العيب: الخدمة المجانية تنام بعد 15 دقيقة بدون طلبات، وأول طلب بعد النوم يأخذ حوالي دقيقة. الحل: تنبيه مجاني كل 10 دقائق على رابط /health من Cloudflare Worker الحالي أو أي خدمة cron مجانية، فيفضل صاحيًا.

## الخطوات لمحمود
1. ادخل render.com وسجل بحساب GitHub أو الإيميل، من غير بطاقة.
2. New ثم Web Service، واربط مستودع الكود أو ارفع الملفات.
3. اختر Region: Frankfurt، وPlan: Free.
4. Start Command: node server.js
5. في Environment ضيف بنفسك: BINANCE_API_KEY وBINANCE_API_SECRET وRELAY_SHARED_SECRET نفس كلمة سر الربط في Supabase بالظبط.
6. Deploy، وخد رابط الخدمة مثل https://haydaymax-binance-relay.onrender.com
7. في Supabase Secrets عدّل BINANCE_RELAY_URL لقيمة رابط Render.
8. اختبر الاتصال من إدارة المتجر. لو ظهر مفعّل، جرّب شحن صغير حقيقي بملاحظة دفع وتأكد الرصيد اتضاف مرة واحدة.
9. بعد النجاح احذف مفاتيح Binance من Supabase وCloudflare وخليها في Render بس.

## إبقاء الخدمة صاحية مجانًا
- Cloudflare Worker الحالي haydaymax-binance-relay يضيف Cron Trigger كل 10 دقائق يطلب رابط Render /health فقط، من غير مفاتيح Binance.
- أو cron-job.org مجاني كل 10 دقائق على نفس الرابط.

## ملحوظة أمان
- المفتاح للقراءة فقط، لا سحب ولا تداول.
- الريلاي لا يضيف رصيد بنفسه؛ Supabase يتحقق ويضيف مرة واحدة.
- لا تبعت أي سر في الشات.
