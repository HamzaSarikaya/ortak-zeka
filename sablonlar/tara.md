

## Tarama kuralları
- Çalışma klasöründeki dosyaları dosya okuma / arama araçlarınla incele. `.env*`, `*.pem`, `*.key`, `auth.json`, `secrets*`,
  `credentials*` dosyalarını AÇMA; `node_modules`, `.next`, `dist`, `.git` içine girme.
- Her bulguya `dosya:satır` yaz ki Claude yalnız o satırları açabilsin. Kod yapıştırma; en çok tek satırlık alıntı.
- Yanıtın ilk satırı: "SONUÇ: <bir cümlelik yanıt>". Sonra en çok {{SATIR}} satır.
