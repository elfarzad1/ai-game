# افزودن داستان

ساده‌ترین راه: خروجی JSON یکی از سناریوهای موجود را بگیرید، ویرایش و وارد کنید.
ساختار کامل: `ScenarioBlueprint` در `src/engine/types.ts`.

بخش‌های اصلی: `locations` (مکان‌ها)، `actors` (شخصیت‌ها، با `kind` و `factionId`)، `factions`،
`relationships` (علاقه/اعتماد اولیه)، `evidence`، `tasks`، `endings`.

## بخش دنیای زنده (`living`، اختیاری)

```json
"living": {
  "tags": [{ "id": "greed", "words": ["رشوه بگیر", "باج"] }],
  "groups": [
    { "id": "mafia",  "name": "مافیا", "values": { "greed": 2 },  "members": ["actor_boss"] },
    { "id": "police", "name": "پلیس",  "values": { "greed": -2 }, "members": ["actor_partner"] }
  ]
}
```

- `values`: مثبت یعنی ارزش، منفی یعنی ضدارزش (۳- تا ۳+).
- `members`: شناسه‌ی شخصیت‌ها. عضو هیچ گروهی نبودن یعنی بی‌واکنش.
- علاقه‌ی ۴۰ به بالا (`affinity`) یعنی دوست: شایعه را رد می‌کند، و اگر خودش ببیند برمی‌گردد.
- اگر `living` نباشد، ارزش‌های پیش‌فرض قانون‌مدار برای همه اعمال می‌شود.
- «مخفیانه» در دستور یعنی کسی ندید.
