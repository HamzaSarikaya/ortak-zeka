# Ortak Zeka — referans (geliştirici notları; Claude'un her seferinde okuması gerekmez)

## Dosyalar
- `ortak.sh` — tek giriş noktası (komutlar en üstteki yorumda).
- `kota.cjs` — canlı kota okuma (Codex `app-server` JSON-RPC `account/rateLimits/read`; Antigravity `agy -p /usage --output-format json`),
  iş öncesi karar (`--karar`), iş sonrası ölçüm (`--olc`), `--rapor`.
- `surec.ps1` — yan süreçleri iş klasörü yolundan bulur / kapatır (`-EncodedCommand` ile çalışır).
- `kanca-commit.mjs` — isteğe bağlı Claude Code kancası: `git commit` öncesi hakemi hatırlatır (engellemez).
- `sablonlar/` — `kod-hakemi.md`, `plan-hakemi.md`, `arastir.md`, `tara.md`, `gorsel.md`.
- `ayar.ornek.sh` — kişisel ayar örneği; asıl dosya `~/.ortak-zeka/ayar.sh` (depoya girmez).
- Veriler `~/.ortak-zeka/` (ya da `ORTAK_ZEKA_KOK`): `isler/` (14 günden eskisi günde bir kendiliğinden silinir), `maliyet.tsv`
  (iş başına harcanan %), `isabet.tsv` (Claude'un hakem doğrulaması), `model-red.tsv` (sunucunun reddettiği hesap+model, 24 saat),
  `kilit/`, `bos/` (araştırma / görsel işlerinin boş çalışma klasörü).

## Hesaplar ve modeller
- Codex hesapları `ayar.sh` `CODEX_HESAPLAR` dizisindeki `CODEX_HOME` klasörleridir; hesap değişimi şifreyle değil klasörle olur
  (ikinci hesaba giriş: `CODEX_HOME=~/.codex-2 codex login`). Betik `auth.json`'a dokunmaz, sıfırlama hakkı kullanmaz.
- Bir hesabın `models_cache.json` listesinde görünen model sunucuda kapalı olabilir; betik sıradaki modele düşer ve reddi 24 saat hatırlar.
- Codex sınıfları (`models_cache.json` açıklamalarına göre): `guclu` en güçlü / karmaşık iş, `normal` hızlı günlük kod, `gorsel`
  görsel anlama, `hafif` ucuz-kolay. Sınıfın model zinciri `ortak.sh` `codex_zincir`'de; yeni model çıkınca orayı güncelle.
- Antigravity (`~/.gemini/bin/agy.exe`, ya da `AGY`): `gemini-4-{neon,hydrogen}-{low..xhigh}`, `gemini-4-carbon-{low..high}`,
  `claude-{opus,sonnet}-5-5-{low..high}`. Carbon en derin akıl yürütme, Neon dengeli, Hydrogen hızlı ve verimli.
  Gemini grubu ile "Claude and GPT" grubu ayrı kotadır.
- Hesap sırası: uygunlar arasında haftalık penceresi en önce sıfırlanacak hesap önce (kullanılmayan kota boşa gider).

## Kota tahmini
Aynı sağlayıcı + iş türü + model anahtarının son 7 ölçümü; hemen düşen işler (limit, meşgul, model yok, %1'den az harcayıp başarısız)
sayılmaz; ortancanın 3 katından büyük (başka kullanımın şişirdiği) ölçümler atılır; kalanların en büyüğü + 1 puan. Ölçüm yoksa aynı
modelin her işi, o da yoksa Codex 5 / Antigravity 6 (5 saatlik), 3 (haftalık). Tahmin garanti değildir: iş beklenenden çok harcarsa kalan
sınırın biraz altına inebilir; aynı hesabı başka biri kullanıyorsa ölçüm kirlenir.

## Bilinen tuzaklar (Windows + Git Bash)
- Git Bash `/usage` gibi `/` ile başlayan argümanı yola çevirir → `MSYS_NO_PATHCONV=1`.
- Arka planda (`&`) başlatılan komutun stdin'i açıkça yönlendirilmezse `/dev/null` olur: Codex "No prompt" der, Antigravity kendi
  `--print-timeout`'una rağmen asılı kalabilir → açık yönlendirme + dışarıdan `timeout`.
- `timeout` aldığı TERM'i süreç grubuna geri yayar; kapanış adımı ikinci sinyalle yarıda kesilir → kapanışta sinyaller yok sayılır,
  yan süreç `kill -9` ile.
- Git Bash'te Windows süreç ağacı güvenilir değil → yan süreçler komut satırlarındaki iş klasörü yolundan bulunur; yalnız
  agy/codex/node/timeout süreçlerine bakılır (aramayı yapan kabuk da yolu içerebilir; kabuğun kendisi kapanmasın).
- PowerShell betiği stdin'den (`-Command -`) okununca çok satırlı bloklar çalışmıyor → `-EncodedCommand`.
- Windows `git.exe`, stdin'den gelen `/c/...` biçimli yolları tanımaz (`check-ignore --stdin` "Invalid path") → göreli yol.
- Antigravity `plan` kipinde terminal komutu ve çalışma klasörü dışı okuma reddedilir, tur yanıtsız biter. Ret rastgele de olabiliyor →
  kota yeterse bir kez, daha net uyarıyla yinelenir; yine olursa IZIN_RED.
- Codex `read-only` kum havuzu Windows'ta okumayı da engelleyip 0 ile çıkabiliyor → `workspace-write` + ağ kapalı + iş sonrası değişiklik
  denetimi (salt okuma bir garanti değil, "yazma istenmedi + sonradan denetlendi").
- Kota / hata sözcükleri yalnız başarısız işte ve aracın kendi hata çıktısında aranır (yanıt "rate limit" kodunu anlatabilir).
- Antigravity web araştırmasında kaynak olarak Google yönlendirme adresi verebiliyor; şablon asıl sayfa adresini ister.
- Gemini görsel üretimi komut satırından dosya olarak alınamıyor → görsel üretimi Codex ile.

## Denetim geçmişi
- 1. sürüm: Gemini 8 bulgu (hepsi doğru, düzeltildi).
- 2. sürüm: Gemini + Codex + Antigravity Opus aynı istemle denetledi; birleşik liste uygulandı. Reddedilenler: "skill açıklaması
  250 karakterde kesilir" (belgede sınır 1.536), tahminde ortanca (katı kota sınırıyla çelişir), commit öncesi zorunlu kanca
  (engellemeyen hatırlatma yapıldı), Codex konuşmasını sürdürme (oturum kimliği güvenilir alınamıyor).
- 2. sürümün çapraz denetimi (skill'in kendisiyle, `hakem --kim ikili`): Gemini 8 + Codex 7 bulgu, ikinci turda 4 bulgu daha; hepsi doğru,
  düzeltildi (kota her yolda, gizli değer kalıpları, büyük harfli gizli dosyalar, alt betik ve yan süreç temizliği, boş klasörde araştırma,
  Windows yol sorunu, tahmin).
