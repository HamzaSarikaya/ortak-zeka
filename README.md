# Ortak Zeka

**Claude Code için çok modelli işbölümü skill'i.** Claude yönetir ve son kontrolü yapar; Gemini, Antigravity'deki Claude modelleri ve
bir ya da birden çok ChatGPT/Codex hesabı **işçi** ve **hakem** olur. Amaç: Claude tokenını yiyen işleri (web araştırması, uzun okuma,
görsel inceleme) dışarı vermek ve Claude'un yazdığı kodu başka bir model ailesine denetletmek.

*English summary below.*

## Ne yapar

- **Hakem:** commit'lenmemiş farkı (ya da `--temel <commit>` ile bir aralığı) Gemini'ye / Codex'e / ikisine birden denetletir; bulgular
  `dosya:satır`, tetikleme ve kanıtla gelir. Claude doğrular, yalnız doğruları düzeltir; `--devam` ile ikinci tur aynı konuşmada sürer.
- **İşçi:** `arastir` (web araştırması), `tara` (kod / log / belge özeti), `gorsel-bak` (ekran görüntüsü / arayüz inceleme), genel
  `gemini` / `claude` / `codex` komutları. Model ve efor işe göre seçilir.
- **Kota koruması:** her işten önce canlı kota okunur ve o iş türünün geçmiş harcaması tahmin edilir; iş sonrası 5 saatlik ya da haftalık
  kota `ESIK`'in (varsayılan %15) altına inecekse o hesap kullanılmaz, sonrakine geçilir; hepsi sınırdaysa iş çalışmaz. Aşmak yalnız
  `--zorla` ile.
- **Gizlilik:** `.env*`, anahtar dosyaları, `auth.json`, veritabanı dosyaları farka girmez (büyük/küçük harf duyarsız); istem ve fark
  bilinen sır kalıplarına (API anahtarları, JWT, parolalı adres, adı SECRET / TOKEN / PASSWORD ile biten değişkenlere değer ataması …) karşı taranır, eşleşirse gönderilmez;
  dış modelin yanıtı da ekrana basılmadan taranır. Projeye özgü kalıplar `ayar.sh` `EK_GIZLI` ile eklenir.
- **Sağlamlık:** hesap başına kilit, zaman aşımı, kesilince yan süreçlerin kapatılması, okuma işinde dosya değişikliği denetimi,
  "işi yapamadım" diyen yanıtların ayıklanması (SUPHELI).

## Gereksinimler

- **Windows + Git Bash** (betik `cygpath`, `powershell.exe` kullanır; macOS/Linux'ta şu an çalışmaz).
- Node.js 18+, git.
- En az biri: [Codex CLI](https://github.com/openai/codex) (`codex login` yapılmış; PATH'te değilse `ayar.sh` `CODEX_EXE`), Google
  Antigravity CLI (`agy`; varsayılan `~/.gemini/bin/agy.exe`, değilse `ayar.sh` `AGY` ile tam `.exe` yolu). Yalnız Codex varsa
  `ayar.sh`'ta `HAKEM_VARSAYILAN=codex`.
- Claude Code.

## Kurulum

```bash
git clone <bu depo> ~/.claude/skills/ortak-zeka
mkdir -p ~/.ortak-zeka && cp ~/.claude/skills/ortak-zeka/ayar.ornek.sh ~/.ortak-zeka/ayar.sh   # düzenle
bash ~/.claude/skills/ortak-zeka/ortak.sh kota                                                    # hesaplar okunuyor mu?
```

Birden çok ChatGPT hesabı: her biri ayrı bir `CODEX_HOME` klasörüdür (`CODEX_HOME=~/.codex-2 codex login`), `ayar.sh`'ta
`CODEX_HESAPLAR=("$HOME/.codex" "$HOME/.codex-2")`.

İsteğe bağlı commit hatırlatması (`~/.claude/settings.json`, commit'i engellemez; Windows yolunu `C:/Users/...` gibi düz eğik
çizgiyle yaz, ters eğik çizgi JSON'u bozar):

```json
{ "hooks": { "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "if": "Bash(git commit*)",
  "command": "node \"<ev klasörün>/.claude/skills/ortak-zeka/kanca-commit.mjs\"", "timeout": 10 } ] } ] } }
```

## Kullanım

Claude Code içinde "ortak zeka", "Gemini kontrol etsin", "ikinci görüş" gibi sözler skill'i çağırır; Claude anlamlı bir kod
değişikliğinden sonra kendiliğinden de kullanabilir. Elle:

```bash
bash ~/.claude/skills/ortak-zeka/ortak.sh hakem --klasor <depo> --odak "ödeme akışı"
bash ~/.claude/skills/ortak-zeka/ortak.sh hakem --kim ikili --kritik --klasor <depo> --temel HEAD~3
bash ~/.claude/skills/ortak-zeka/ortak.sh arastir --metin "X kütüphanesinin güncel sürümü ve kırıcı değişiklikleri"
bash ~/.claude/skills/ortak-zeka/ortak.sh gorsel-bak --gorsel ekran.png --metin "Bu formda erişilebilirlik sorunu var mı?"
bash ~/.claude/skills/ortak-zeka/ortak.sh kota
bash ~/.claude/skills/ortak-zeka/ortak.sh rapor --gun 7
```

Ayrıntı: [`SKILL.md`](SKILL.md) (Claude için kullanım kuralları), [`referans.md`](referans.md) (iç yapı ve bilinen tuzaklar).

## Arayüz (Sevk Masası)

Bütün hesapları tek ekrandan yönetmek için bağımlılıksız yerel bir web arayüzü:

```bash
node ~/.claude/skills/ortak-zeka/arayuz/sunucu.mjs --ac
```

Windows'ta klasördeki **`Ortak Zeka.bat`** dosyasına çift tıklamak da yeter: sunucu küçültülmüş bir pencerede başlar, tarayıcı
açılır (sunucu zaten açıksa yalnız tarayıcı açılır). O pencereyi kapatınca arayüz durur.

- **Kota cetveli**: her hesabın 5 saatlik ve haftalık kalan kotası, %15 sınırı ve yenilenme saati.
- **Kayıt defteri**: bütün işler (hakem, araştırma, tarama, serbest); Antigravity'de aynı konuşmadaki turlar tek kayıtta toplanır.
  Tür, model, durum süzgeci ve istemde arama.
- **Konuşma sayfası**: istem ve yanıt sırayla (#01, #02…), her turun süresi ve harcadığı kota.
- **Sevk formu**: yeni iş gönder (Serbest / Hakem / Araştır / Tara / Görsel bak), Antigravity konuşmasını aynı konuşmada sürdür,
  çalışan işi canlı izle ya da durdur. `Ctrl+Enter` gönderir, `N` yeni sevk açar.
- **Raporlar**: model başına kota tüketimi ve hakem isabeti.

Güvenlik: sunucu yalnız `127.0.0.1:4317`'de dinler; her istek `~/.ortak-zeka/arayuz-anahtar` içindeki rastgele anahtarı ister
(sunucu açılışta anahtarlı adresi yazar). İşler her zaman `ortak.sh` üzerinden, izinli komut ve modellerle başlatılır; %15 sınırını
aşmak (`--zorla`) yalnız formda o iş için ayrıca onaylanırsa olur. Model yanıtları sayfaya HTML olarak değil metin olarak basılır.

## Uyarılar

- Kaynak kodun ve kod farkının **üçüncü taraf modellere gittiğini** unutma. Gizli dosyası olan klasörü `--klasor` olarak verme; dış
  model çalışma klasöründeki dosyaları okuyabilir. Sır taraması bariz kalıpları yakalar, her şeyi değil.
- Codex'te "salt okuma" bir kum havuzu garantisi değildir: yazma istenmez ve iş sonrası değişiklik denetlenir.
- Kota tahmini bir tahmindir; aynı hesabı başka bir araç kullanıyorsa ölçüm kayabilir.
- Model adları (ör. `gpt-6.2-astra`, `gemini-4-neon`) sağlayıcılar değiştikçe eskir; `ortak.sh` içindeki `codex_zincir` ve
  `agy_model`'i güncel tut.
- Bu proje OpenAI, Google ya da Anthropic ile bağlantılı değildir.

---

## English summary

**Ortak Zeka** ("shared intelligence") is a Claude Code skill that lets Claude delegate work to other models and have them review its
output. Gemini and Claude models via the Antigravity CLI, plus one or more ChatGPT/Codex accounts, act as **workers** (web research,
long reading, screenshot review) and **reviewers** (bug-hunting on the uncommitted diff, plan pre-mortems). Claude stays in charge and
verifies every finding before acting on it.

Key features: live quota check before every job with a per-job cost estimate, refusing to push any account below a threshold
(default 15% of both the 5-hour and weekly windows) and rotating across accounts; secret scanning of prompts, diffs and answers
(`.env*`, keys, `auth.json` excluded case-insensitively); per-account locks, timeouts and orphan-process cleanup; second review round in
the same conversation (`--devam`); dual review (`--kim ikili`).

Requirements: Windows + Git Bash, Node.js 18+, git, and the Codex CLI and/or the Antigravity CLI. Install by cloning into
`~/.claude/skills/ortak-zeka` and copying `ayar.ornek.sh` to `~/.ortak-zeka/ayar.sh`. The scripts and messages are in Turkish.

A dependency-free local web UI (`node arayuz/sunucu.mjs --ac`, `127.0.0.1:4317`, token-protected) shows live quota for every account,
the job log grouped into conversations, full prompt/answer transcripts and per-model cost reports, and lets you dispatch new jobs or
continue an Antigravity conversation.

## Lisans

MIT — bkz. [`LICENSE`](LICENSE).
