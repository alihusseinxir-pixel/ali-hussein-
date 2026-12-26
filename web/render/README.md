# مشهد العيادة بالموقع

صور `public/site/film/` تطلع من هذا المجلد. تحتاج بايثون 3.13 مع `pip install bpy` و Playwright.

1. `sched.py` يطلع وقت كل صورة (`wide.json` للكمبيوتر، `tall.json` للموبايل). نفس الأرقام مكتوبة داخل `site.js`.
2. `keys.mjs` يرسم حروف الكيبورد، و `screens.mjs '<قائمة الأوقات>'` يصور شاشة الموبايل (`p###.png`) واللابتوب (`l###.png`) من `ui.html` داخل `ui/`.
3. `python scene.py wide 1600 1000 14 out/wide "$(cat wide.json)"` وللموبايل `tall 720 1290 14 out/tall`.
4. تتحول الصور إلى WebP باسم `wide-000.webp` و `tall-000.webp`.

المسارات داخل ملفات `.mjs` خاصة بجهاز العمل، بدلها إذا نقلت المجلد.
