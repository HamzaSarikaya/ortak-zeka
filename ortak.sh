#!/usr/bin/env bash
# Ortak Zeka 2: Claude yönetir; Gemini ve Claude (Antigravity) ile bir ya da daha çok ChatGPT/Codex hesabı işçi ve hakem olur.
# Git Bash'te çalışır. Bütün çıktı iş klasörüne yazılır; ekrana yalnız durum, yol ve kısa yanıt gelir.
#
#   ortak.sh hakem   [--kim gemini|codex|claude|ikili|auto] [--kritik] [--klasor <depo>] [--temel <ref>] [--dosya <plan.md>]... [--odak "<metin>"] [--devam <iş klasörü>]
#   ortak.sh arastir --metin "<soru>" [--satir 25]                 # web araştırması (Gemini Hydrogen)
#   ortak.sh tara    --metin "<ne aranacak>" --klasor <dizin>      # kod / log / belge tarama ve özet (Gemini Hydrogen)
#   ortak.sh gorsel-bak --gorsel <resim>... --metin "<soru>"      # ekran görüntüsü / arayüz / görsel inceleme (Codex Terra; kota yoksa Gemini)
#   ortak.sh gemini|claude|codex (--istem <dosya|-> | --metin "<istem>") [--klasor <dizin>] [--model <ad|sınıf>] [--efor ...] [--gorsel <resim>] [--yaz]
#   ortak.sh devam   --is <iş klasörü> (--metin|--istem)          # Antigravity konuşmasını sürdür (ikinci tur, daha ucuz)
#   ortak.sh kota | kota-json | rapor [--gun 7] | temizle [--gun 14] | isabet --is <klasör> --dogru N --yanlis M [--emin K]
#   Ortak seçenekler: --sure <sn> (varsayılan 540) --ad <ad> --goster <satır> --hesap auto|1|2|... (Codex; ayar.sh CODEX_HESAPLAR)
#   --zorla : %15 kota sınırını aşar. YALNIZ kullanıcı o iş için açıkça "zorla / sınırı aş" dediyse. Eşik ayar.sh ESIK.
#
# Modeller: Antigravity: neon | carbon | hydrogen | sonnet | opus (ya da tam ad, ör. gemini-4-neon-high); GPT modelleri Antigravity üzerinden kullanılmaz (ChatGPT işi: codex).
#           Codex: guclu | normal | hafif | gorsel (sınıf; hesabın açtığı en iyi model seçilir) ya da tam ad (gpt-6.2-astra ...).
# Çıkış: 0 TAMAM | 1 kullanılamaz (BOS/SANDBOX/SUPHELI/IZIN_RED/MODEL_YOK) | 2 kullanım hatası | 3 zaman aşımı
#        | 4 kota sınırı (%15) ya da sağlayıcı limiti | 5 meşgul | 6 okuma kipinde (Codex) dosya değişti
# Geçmiş: referans.md "Denetim geçmişi".
set -u

BURASI="$(cd "$(dirname "$0")" && pwd)"
SABLON="$BURASI/sablonlar"
AGY="${AGY:-$HOME/.gemini/bin/agy.exe}"
KOK="${ORTAK_ZEKA_KOK:-$HOME/.ortak-zeka}"
ISLER="$KOK/isler"
mkdir -p "$ISLER"

# ---- kişisel ayarlar: $KOK/ayar.sh (depoda yok; örnek ayar.ornek.sh). Varsayılanlar: ----
ESIK=15                          # her hesapta 5 saatlik VE haftalık kotanın en az bu kadarı (%) kalır
CODEX_HESAPLAR=("$HOME/.codex")  # Codex hesap klasörleri (CODEX_HOME); sıra = hesap numarası (1, 2, ...)
EK_GIZLI=""                      # kendi projelerine özgü gizli değer kalıpları (grep -E), ör. 'MYAPP_[A-Z_]*KEY='
HAKEM_VARSAYILAN=gemini          # --kim verilmezse hakem: gemini | codex | claude | ikili | auto (yalnız Codex varsa: codex)
# CODEX_EXE=...                  # codex komutu PATH'te değilse tam yolu (kota.cjs de kullanır)
[ -f "$KOK/ayar.sh" ] && . "$KOK/ayar.sh"
case "$ESIK" in ''|*[!0-9]*) echo "HATA: ayar.sh ESIK sayı olmalı" >&2; exit 2 ;; esac

hata() { echo "HATA: $*" >&2; exit 2; }
win() { cygpath -w "$1"; }
codex_home() { local i="${1:-1}"; [ "$i" -ge 1 ] 2>/dev/null && [ "$i" -le "${#CODEX_HESAPLAR[@]}" ] && echo "${CODEX_HESAPLAR[$((i - 1))]}"; }
_ch=""; for _h in "${CODEX_HESAPLAR[@]}"; do _ch="${_ch:+$_ch$'\n'}$(win "$_h")"; done   # satır satır (";" yolda geçebilir)
export ORTAK_ZEKA_ESIK="$ESIK" ORTAK_ZEKA_KOK_WIN="$(win "$KOK")" AGY_WIN="$(win "$AGY")" ORTAK_ZEKA_CODEX_HOMES_WIN="$_ch"
[ -n "${CODEX_EXE:-}" ] && export CODEX_EXE
KOTA_JS="$(win "$BURASI/kota.cjs")"

ISTEM=""; METIN=""; KLASOR="$PWD"; KLASOR_VERILDI=0; MODEL=""; EFOR=""; YAZ=0; ZORLA=0; AD=""; SURE=540; HESAP="auto"
KIM=""; KRITIK=0; TEMEL=""; ODAK=""; DEVAM=""; IS_ARG=""; DOGRU=0; YANLIS=0; EMIN=0; GUN=""; SATIR=25
GOSTER=40; SABLON_EK=""; DOSYALAR=(); GORSELLER=(); GORSELLER_IS=()
IS=""; KILIT=""; COCUK=""; OLC=0; SECILEN=""; OLCUM_TUR=""; OLCUM_MODEL=""; HAKEM=0; CONV=""; BASLA=$SECONDS; TOKEN=""
ADAYLAR=""; MODEL_KULLANILAN=""
ORIJINAL=("$@")

komut="${1:-}"; [ $# -gt 0 ] && shift
while [ $# -gt 0 ]; do
  case "$1" in --yaz|--zorla|--kritik) ;; *) [ $# -ge 2 ] || hata "$1 bir değer ister" ;; esac
  case "$1" in
    --istem) ISTEM="$2"; shift 2 ;;      --metin) METIN="$2"; shift 2 ;;
    --klasor) KLASOR="$2"; KLASOR_VERILDI=1; shift 2 ;;    --model) MODEL="$2"; shift 2 ;;
    --efor) EFOR="$2"; shift 2 ;;        --ad) AD="$2"; shift 2 ;;
    --sure) SURE="$2"; shift 2 ;;        --hesap) HESAP="$2"; shift 2 ;;
    --kim) KIM="$2"; shift 2 ;;          --temel) TEMEL="$2"; shift 2 ;;
    --odak) ODAK="$2"; shift 2 ;;        --devam) DEVAM="$2"; shift 2 ;;
    --is) IS_ARG="$2"; shift 2 ;;        --gun) GUN="$2"; shift 2 ;;
    --dogru) DOGRU="$2"; shift 2 ;;      --yanlis) YANLIS="$2"; shift 2 ;;
    --emin) EMIN="$2"; shift 2 ;;        --satir) SATIR="$2"; shift 2 ;;
    --goster) GOSTER="$2"; shift 2 ;;    --sablon) SABLON_EK="$2"; shift 2 ;;
    --dosya) DOSYALAR+=("$2"); shift 2 ;; --gorsel) GORSELLER+=("$2"); shift 2 ;;
    --yaz) YAZ=1; shift ;;               --zorla) ZORLA=1; shift ;;
    --kritik) KRITIK=1; shift ;;
    *) hata "bilinmeyen seçenek: $1" ;;
  esac
done

[ "$HESAP" = auto ] || [ -n "$(codex_home "$HESAP")" ] || hata "--hesap auto ya da 1..${#CODEX_HESAPLAR[@]} olmalı (ayar.sh CODEX_HESAPLAR)"
KIM="${KIM:-$HAKEM_VARSAYILAN}"
case "$KIM" in gemini|codex|claude|ikili|auto) ;; *) hata "--kim gemini|codex|claude|ikili|auto" ;; esac
case "$EFOR" in ''|low|medium|high|xhigh) ;; *) hata "--efor low|medium|high|xhigh" ;; esac
for s in "$SURE" "$SATIR" "$GOSTER" "$DOGRU" "$YANLIS" "$EMIN"; do case "$s" in ''|*[!0-9]*) hata "sayı bekleniyordu: $s" ;; esac; done
case "$SABLON_EK" in ''|arastir|tara|gorsel) ;; *) hata "--sablon arastir|tara|gorsel" ;; esac
[ -n "$DEVAM" ] && DEVAM="$(cygpath -u "$DEVAM")"
[ -n "$IS_ARG" ] && IS_ARG="$(cygpath -u "$IS_ARG")"
[ -d "$KLASOR" ] || hata "klasör yok: $KLASOR"
KLASOR="$(cd "$KLASOR" && pwd)"
case "$KLASOR/" in "$KOK/bos/") ;; "$KOK/"*) hata "--klasor ortak-zeka'nın kendi klasörü olamaz" ;; esac   # bos: arastir / gorsel-bak'ın boş klasörü
for g in "${GORSELLER[@]}"; do [ -f "$g" ] || hata "görsel yok: $g"; done
for d in "${DOSYALAR[@]}"; do [ -f "$d" ] || hata "dosya yok: $d"; done

# ---------------- iş klasörü ve kendiliğinden temizlik ----------------
temizle() { # $1 gün
  find "$ISLER" -mindepth 1 -maxdepth 1 -type d -mtime "+$1" -exec rm -rf {} + 2>/dev/null
  touch "$KOK/.son-temizlik"
}
yeni_is() { # $1 etiket
  [ -n "$IS" ] && return 0
  [ -n "$(find "$KOK/.son-temizlik" -mtime -1 2>/dev/null)" ] || temizle 14   # günde bir: 14 günden eski işler
  local ad="${AD:-$1}"
  ad="$(printf '%s' "$ad" | tr -c 'a-zA-Z0-9-' '-' | cut -c1-40)"
  IS="$ISLER/$(date +%Y%m%d-%H%M%S)-$ad-$$"
  mkdir -p "$IS"; printf 'komut=%s tur=%s\n' "$komut" "$1" >> "$IS/bilgi.txt"
}

# ---------------- kilit (hesap/grup başına) ve yan süreç ----------------
kilit_birak() {
  if [ -n "$KILIT" ] && [ "$(cat "$KILIT/pid" 2>/dev/null)" = "$$" ]; then rm -f "$KILIT/pid"; rmdir "$KILIT" 2>/dev/null; fi
  KILIT=""; return 0
}
kilit_al() { # $1 ad (agy-gemini, agy-claude, codex-1, codex-2, ...); alınamazsa 1 döner
  [ -n "$KILIT" ] && return 0
  mkdir -p "$KOK/kilit"
  local k="$KOK/kilit/$1" pid
  if ! mkdir "$k" 2>/dev/null; then
    pid="$(cat "$k/pid" 2>/dev/null)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then return 1; fi
    if [ -z "$pid" ] && [ -z "$(find "$k" -maxdepth 0 -mmin +2 2>/dev/null)" ]; then return 1; fi
    rm -f "$k/pid"; rmdir "$k" 2>/dev/null                       # sahibi ölmüş kilit
    mkdir "$k" 2>/dev/null || return 1
  fi
  echo $$ > "$k/pid"; KILIT="$k"
}
# Yan süreçler komut satırlarındaki iş klasörü yolundan bulunur (Git Bash'te Windows süreç ağacı güvenilir değil).
surec_ps() { # surec.ps1, kodlanmış komut olarak (stdin ile çok satırlı bloklar çalışmıyor; yürütme ilkesine de takılmaz)
  powershell.exe -NoProfile -NonInteractive -EncodedCommand "$(node -e 'process.stdout.write(Buffer.from(require("fs").readFileSync(process.argv[1],"utf8"),"utf16le").toString("base64"))' "$(win "$BURASI/surec.ps1")")"
}
cocuk_oldur() { # $1 "zorla": dış araç bitmiş görünse de iş klasörüne bağlı yan süreçleri ara (zaman aşımı)
  if [ "${1:-}" = zorla ] && [ -n "$IS" ]; then ORTAK_OLDUR="$(win "$IS")" surec_ps >/dev/null 2>&1; fi
  if [ -n "$COCUK" ] && kill -0 "$COCUK" 2>/dev/null; then
    ORTAK_OLDUR="$(win "$IS")" surec_ps >/dev/null 2>&1
    kill -9 "$COCUK" 2>/dev/null   # TERM değil: timeout aldığı TERM'i süreç grubuna (bu betiğe) geri yayar
  fi
  COCUK=""
}
yetimleri_temizle() { # sahibi (ortak.sh) ölmüş eski yan süreçler: Bash aracı betiği sert öldürdüyse tuzak çalışmaz
  local wp sahip
  ORTAK_LISTELE=1 surec_ps 2>/dev/null | tr -d '\r' | while read -r wp sahip; do
    [ -n "$sahip" ] && ! kill -0 "$sahip" 2>/dev/null && taskkill //F //PID "$wp" >/dev/null 2>&1 && echo "NOT: sahibi kapanmış eski bir yan süreç ($wp) kapatıldı." >&2
  done
  return 0
}
ALTLAR=(); GECICI=""
cikista() { # kapanış yarıda kesilmesin; ikili / auto / gorsel-bak alt betikleri de kapatılır (kendi tuzakları yan süreçlerini temizler)
  trap '' TERM INT HUP
  local p
  for p in "${ALTLAR[@]}"; do kill -0 "$p" 2>/dev/null && kill -TERM "$p" 2>/dev/null; done
  for p in "${ALTLAR[@]}"; do wait "$p" 2>/dev/null; done
  cocuk_oldur; kilit_birak
  [ -n "$GECICI" ] && rm -rf "$GECICI"
}
trap cikista EXIT; trap 'exit 130' INT; trap 'exit 143' TERM HUP
cocuk_calistir() { # dış aracı arka planda başlatır; betik kesilirse yan süreçler iş klasörü yolundan bulunup kapatılır
  "$@" < "${GIRDI:-/dev/null}" &   # arka plan işinde stdin açıkça verilmezse bash /dev/null bağlar
  COCUK=$!
  wait "$COCUK"; local k=$?
  COCUK=""; return $k
}

# ---------------- okuma kipinde değişiklik izi ----------------
GIT_DEPO=0
iz_baslat() {
  touch "$IS/.baslangic"
  if git -C "$KLASOR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    GIT_DEPO=1; git -C "$KLASOR" status --porcelain -uall 2>/dev/null > "$IS/.durum-once"
  fi
}
degisen_dosya() {
  local l
  # göreli yollar: Windows git.exe stdin'den gelen /c/... yollarını tanımıyor (check-ignore "Invalid path" verir)
  l="$(cd "$KLASOR" && find . \( -name .git -o -name node_modules -o -name .next -o -name dist -o -name build -o -name .turbo \
        -o -name .cache -o -name coverage -o -name __pycache__ -o -name .venv -o -name target -o -name .ortak-zeka \) -prune \
        -o -type f -newer "$IS/.baslangic" -print 2>/dev/null | sed 's|^\./||' | head -n 5000)"
  if [ "$GIT_DEPO" = 1 ] && [ -n "$l" ]; then   # önce git'in yok saydıkları çıkarılır, liste en sonda kısaltılır
    local y; y="$(printf '%s\n' "$l" | git -C "$KLASOR" check-ignore --stdin 2>/dev/null)"
    [ -n "$y" ] && l="$(printf '%s\n' "$l" | grep -vxF -f <(printf '%s\n' "$y"))"
  fi
  if [ "$GIT_DEPO" = 1 ]; then
    git -C "$KLASOR" status --porcelain -uall 2>/dev/null | diff -q - "$IS/.durum-once" >/dev/null 2>&1 \
      || l="$(printf '%s\n%s' "$l" "(git status değişti: silme / ad değiştirme olabilir)")"
  fi
  printf '%s' "$l" | sed '/^$/d' | head -n 5
}
okuma_denetle() { # $1 agy|codex
  [ "$YAZ" = 1 ] && return 0
  local d; d="$(degisen_dosya)"
  [ -n "$d" ] || return 0
  printf '%s\n' "$d" > "$IS/degisen.txt"
  if [ "$1" = agy ]; then
    # Antigravity plan kipi dosya yazamaz: değişiklik büyük olasılıkla Claude'dan / kullanıcıdan; yanıt geçerli sayılır.
    echo "NOT: iş sürerken klasörde değişiklik oldu (Antigravity plan kipi yazamaz; hakem eski hâli görmüş olabilir)."
  else
    echo "UYARI: okuma kipinde şu dosyalar değişti (Codex ya da aynı anda çalışan başka biri):"; printf '%s\n' "$d" | sed 's/^/  /'
    sonucu_bas "DEGISTI" 6
  fi
}

# ---------------- gizlilik ----------------
GUCLU_GIZLI='(sk-[A-Za-z0-9_-]{20,}|sk_(live|test)_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{10,}|[a-z][a-z0-9+.-]*://[^:/[:space:]"'"'"']+:[^@[:space:]"'"'"']{4,}@|(SMTP|MAIL|DB|DATABASE)_[A-Z0-9_]*(KEY|PASS|PWD)[[:space:]]*=[[:space:]]*["'"'"']?[^[:space:]$"'"'"'{]{8,}|[A-Z0-9_]*(SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|_PASS|_PWD)[[:space:]]*=[[:space:]]*["'"'"']?[^[:space:]$"'"'"'{]{8,})'
[ -n "$EK_GIZLI" ] && GUCLU_GIZLI="${GUCLU_GIZLI%)}|$EK_GIZLI)"   # ayar.sh: projeye özgü kalıplar
# bozuk desen grep'i hataya düşürür ve tarama sessizce kapanır: baştan denetle
printf 'x\n' | grep -qE "$GUCLU_GIZLI" 2>/dev/null; [ $? = 2 ] && { echo "HATA: ayar.sh EK_GIZLI geçerli bir grep -E deseni değil" >&2; exit 2; }
SIFRE_BENZERI='(password|parola|sifre|şifre)[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"']{6,}["'"'"']'
gizli_denetle() { # $1 dosya, $2 ne, $3 "sil" ise reddedilen kopya silinir
  local s; s="$(grep -nE "$GUCLU_GIZLI" "$1" 2>/dev/null | cut -d: -f1 | head -n 5 | tr '\n' ' ')"
  if [ -n "$s" ]; then
    [ "${3:-}" = sil ] && rm -f "$1"
    hata "$2 içinde gizli değere benzeyen metin var (satır: $s); dış yapay zekaya gönderilmedi"
  fi
  if grep -qiE "$SIFRE_BENZERI" "$1" 2>/dev/null; then
    if [ "$2" = istem ]; then [ "${3:-}" = sil ] && rm -f "$1"; hata "istemde şifreye benzeyen değer var; gönderilmedi"; fi
    echo "NOT: $2 içinde şifreye benzeyen sabit değer var (deneme verisi olabilir); gönderiliyor." >&2
  fi
}
DISLA=(':(exclude,glob,icase)**/.env*' ':(exclude,glob,icase)**/*.pem' ':(exclude,glob,icase)**/*.key' ':(exclude,glob,icase)**/*.p12' \
       ':(exclude,glob,icase)**/auth.json' ':(exclude,glob,icase)**/*secret*' ':(exclude,glob,icase)**/*credential*' ':(exclude,glob,icase)**/id_rsa*' \
       ':(exclude,glob,icase)**/id_ed25519*' ':(exclude,glob,icase)**/*.sqlite*' ':(exclude,glob,icase)**/*.db')

okuma_kurali() {
  local web="Web araması serbest."; [ "$HAKEM" = 1 ] && web="Web araması yapma."
  if [ "$1" = agy ]; then
    echo "Terminal komutu ÇALIŞTIRMA (git dahil; izin yok, tur boşa gider): dosyaları dosya okuma / arama araçlarınla aç. YALNIZ çalışma klasöründeki ve sana yolu verilen dosyaları oku; başka yolu (ev klasörü, ayar dosyaları) okumaya ÇALIŞMA: izin verilmez ve tur yanıtsız biter. Bir bilgi eksikse yanıtında belirt. $web"
  else
    echo "Ağ kapalı. Dosyaları yalnız okuyan kabuk komutlarıyla oku (Get-Content, rg, git diff/show/log); yazan komut çalıştırma."
  fi
}

# ---------------- sonuç ----------------
sonucu_bas() { # $1 durum, $2 kod
  if [ "$2" = 3 ]; then cocuk_oldur zorla; else cocuk_oldur; fi
  if [ "${OLC:-0}" = 1 ]; then   # iş gerçekten çalıştıysa harcanan kotayı ölç (sonraki tahminler buradan)
    OLC=0
    local o; o="$(node "$KOTA_JS" --olc "$(win "$IS/kota-once.json")" --tur "$OLCUM_TUR" --model "$OLCUM_MODEL" --sec "$SECILEN" \
      --durum "${1%% *}" --sure "$((SECONDS - BASLA))" --token "$TOKEN" 2>&1)"
    echo "kota: $o" | tee -a "$IS/bilgi.txt"
  fi
  echo "DURUM: $1"
  [ -n "$IS" ] && printf 'durum=%s kod=%s sure=%s\n' "${1%% *}" "$2" "$((SECONDS - BASLA))" >> "$IS/bilgi.txt"
  [ -n "$IS" ] && echo "İŞ KLASÖRÜ: $(win "$IS")"
  if [ -n "$IS" ] && [ -s "$IS/yanit.txt" ]; then
    if grep -qE "$GUCLU_GIZLI" "$IS/yanit.txt"; then
      echo "UYARI: yanıtta gizli değere benzeyen metin var; ekrana basılmadı. Dosyayı dikkatle aç."
    else
      local n s; n=$(awk 'END{print NR}' "$IS/yanit.txt"); s="$GOSTER"; [ "$2" = 0 ] || s=5
      echo "--- yanıt ($n satır) ---"
      awk -v s="$s" 'NR<=s' "$IS/yanit.txt"
      [ "$n" -gt "$s" ] && echo "... (tamamı: $(win "$IS/yanit.txt"))"
    fi
  fi
  exit "$2"
}

ek_sablon() { # $1 şablon adı -> yer tutucular doldurulup istemin sonuna eklenir
  local g="" x
  for x in "${GORSELLER_IS[@]}"; do g="$g $x"; done
  SATIR_S="$SATIR" TARIH_S="$(date +%Y-%m-%d)" GORSEL_S="${g:- (eklenen görseller)}" node -e '
    const fs=require("fs"); const e=process.env; let t=fs.readFileSync(process.argv[1],"utf8");
    t=t.split("{{SATIR}}").join(e.SATIR_S).split("{{TARIH}}").join(e.TARIH_S).split("{{GORSELLER}}").join(e.GORSEL_S);
    fs.appendFileSync(process.argv[2],t);' "$(win "$SABLON/$1.md")" "$(win "$IS/istem.md")"
}

istem_hazirla() { # $1 agy|codex
  if [ "$HAKEM" = 0 ]; then
    if [ -n "$METIN" ]; then printf '%s\n' "$METIN" > "$IS/istem.md"
    elif [ "$ISTEM" = "-" ]; then cat > "$IS/istem.md"
    elif [ -n "$ISTEM" ]; then [ -f "$ISTEM" ] || hata "istem dosyası yok: $ISTEM"; [ "$ISTEM" -ef "$IS/istem.md" ] || cp "$ISTEM" "$IS/istem.md"
    else hata "--istem <dosya|-> ya da --metin \"...\" gerekli"; fi
  fi
  [ -s "$IS/istem.md" ] || hata "istem boş"
  gizli_denetle "$IS/istem.md" istem sil
  # Antigravity yalnız çalışma klasörünü ve iş klasörünü okuyabilir: görseller iş klasörüne kopyalanır.
  local x i=0 hedef
  for x in "${GORSELLER[@]}"; do
    i=$((i + 1)); hedef="$IS/gorsel-$i.${x##*.}"; cp "$x" "$hedef"; GORSELLER_IS+=("$(win "$hedef")")
  done
  [ -n "$SABLON_EK" ] && ek_sablon "$SABLON_EK"
  if [ "$HAKEM" = 0 ] && [ "$YAZ" = 0 ]; then
    printf '\n\n(KURAL: Bu iş SALT OKUMA. Hiçbir dosyayı oluşturma, değiştirme, silme. .env*, *.pem, *.key, auth.json, secrets/credentials dosyalarını AÇMA. %s Yalnız yanıt ver.)\n' "$(okuma_kurali "$1")" >> "$IS/istem.md"
  fi
}

supheli_mi() { # kısa yanıt "yapamadım" diyorsa ya da hakem okuyamadığını söylüyorsa iş yapılmamıştır
  head -n 1 "$IS/yanit.txt" | grep -qiE '^OKUYAMADIM' && return 0
  [ "$(awk 'END{print NR}' "$IS/yanit.txt")" -le 6 ] && grep -qiE 'yapılamadı|yapamadım|okuyamadım|okunamadı|erişemedim|erişim(im)? yok|paylaşırsanız|araç(ı)? (bulunmuyor|yok)|cannot (access|read)|unable to (access|read)' "$IS/yanit.txt"
}

# ---------------- model seçimi ----------------
agy_model() { # $1 varsayılan aile, $2 varsayılan efor -> tam model adı (Antigravity'de efor model adının sonundadır)
  local m="${MODEL:-$1}" e="${EFOR:-$2}"
  case "$m" in opus) m=claude-opus-5-5 ;; sonnet) m=claude-sonnet-5-5 ;; neon|carbon|hydrogen) m="gemini-4-$m" ;; esac
  case "$m" in *-low|*-medium|*-high|*-xhigh) [ -z "$EFOR" ] && e="${m##*-}"; m="${m%-*}" ;; esac
  case "$m" in claude-*|gemini-4-carbon) [ "$e" = xhigh ] && e=high ;; esac   # bunlarda en çok high
  echo "$m-$e"
}
codex_zincir() { # sınıf ya da tam ad -> denenecek modeller (sırayla)
  case "$1" in
    guclu)  echo "gpt-6.2-astra gpt-6-astra gpt-6.2-sol gpt-6.1-sol" ;;
    normal) echo "gpt-6.2-sol gpt-6.1-sol gpt-6.2-astra gpt-6-astra" ;;
    hafif)  echo "gpt-6-luna gpt-reserve gpt-5.6-luna gpt-6.2-sol" ;;
    gorsel) echo "gpt-6.1-terra gpt-6.2-sol gpt-6.1-sol" ;;
    *) echo "$1" ;;
  esac
}
MODEL_RED="$KOK/model-red.tsv"
model_uygun() { # $1 hesap, $2 model: hesabın listesinde var ve son 24 saatte sunucu reddetmemiş
  local ch; ch="$(codex_home "$1")"
  local sinir; sinir=$(( $(date +%s) - 86400 ))
  awk -F'\t' -v h="$1" -v m="$2" -v s="$sinir" '$2==h && $3==m && $1>=s {r=1} END{exit r?0:1}' "$MODEL_RED" 2>/dev/null && return 1
  node -e '
    let j={}; try{ j=require(process.argv[1]); }catch(e){ process.exit(0); }   // liste okunamazsa denemeye izin ver
    const l=j.models||j.data||j; const ad=new Set((Array.isArray(l)?l:Object.values(l)).map(x=>x&&(x.slug||x.id)).filter(Boolean));
    process.exit(ad.size===0||ad.has(process.argv[2])?0:1);' "$(win "$ch/models_cache.json")" "$2"
}

# ---------------- kota kararı ----------------
kota_karar() { # $1 codex|gemini|claude, $2 iş türü, $3 model anahtarı -> ADAYLAR
  local z=(); [ "$ZORLA" = 1 ] && z=(--zorla)
  local k; k="$(node "$KOTA_JS" --karar "$1" --tur "$2" --model "$3" --hesap "$HESAP" "${z[@]}" --once "$(win "$IS/kota-once.json")" 2>&1)"
  echo "kota kararı: $k" >> "$IS/bilgi.txt"
  case "$k" in
    SEC\ *)
      ADAYLAR="$(printf '%s' "$k" | sed 's/^SEC //; s/ |.*//')"; OLCUM_TUR="$2"; OLCUM_MODEL="$3"
      case "$k" in *ZORLANDI*) echo "UYARI: kullanıcı zorladı; %$ESIK kota sınırı aşılıyor." ;; esac ;;
    "RED OKUNAMADI"*) echo "${k#RED }"; sonucu_bas "KOTA_OKUNAMADI" 4 ;;
    *) echo "${k#RED }"; sonucu_bas "KOTA_SINIRI (%$ESIK)" 4 ;;
  esac
}

# ---------------- Antigravity (Gemini ya da Claude) ----------------
agy_calistir() { # $1 iş türü, $2 varsayılan model ailesi, $3 varsayılan efor
  [ -f "$AGY" ] || { echo "DURUM: AGY_YOK (Antigravity CLI bulunamadı: $AGY; ayar.sh AGY ile tam .exe yolunu ver)"; exit 1; }
  case "$MODEL" in *gpt*) hata "Antigravity'de GPT modelleri kullanılmaz; ChatGPT işi için 'codex'" ;; esac
  local model mod="plan" grup=gemini
  model="$(agy_model "$2" "$3")"
  [ "$YAZ" = 1 ] && mod="accept-edits"
  case "$model" in claude-opus-*|claude-sonnet-*) grup=claude ;; gemini-*) ;; *) hata "Antigravity'de yalnız gemini-* ve Claude Opus/Sonnet: $model" ;; esac
  yeni_is "$1"; istem_hazirla agy; yetimleri_temizle
  echo "$1: model=$model kip=$mod klasör=$(win "$KLASOR")" >> "$IS/bilgi.txt"
  # önce kilit, sonra kota: süren bir iş bitip kotayı düşürdükten sonra eski okumayla başlamamak için
  kilit_al "agy-$grup" || { echo "MESGUL: Antigravity $grup tarafında başka bir ortak-zeka işi sürüyor."; sonucu_bas "MESGUL" 5; }
  kota_karar "$grup" "$1" "$model"; SECILEN="$grup"
  local cargs=(); [ -n "$CONV" ] && cargs=(--conversation "$CONV")
  iz_baslat; OLC=1
  local onceki="$PWD" kod deneme st red kim hmesaj
  for deneme in 1 2; do
  cd "$KLASOR"
  GIRDI="$IS/istem.md" MSYS_NO_PATHCONV=1 cocuk_calistir timeout "$((SURE + 60))" "$AGY" --model "$model" --mode "$mod" "${cargs[@]}" --add-dir "$(win "$IS")" \
      --output-format json --print-timeout "${SURE}s" > "$IS/ham.json" 2> "$IS/hata.txt"
  kod=$?
  cd "$onceki"
  node -e '
    const fs=require("fs"); const [ham,yanit]=process.argv.slice(1);
    let r={}; try{ const t=fs.readFileSync(ham,"utf8").replace(/\r/g,"").trim(); const i=t.lastIndexOf("\n{"); r=JSON.parse(i>=0?t.slice(i+1):t.slice(t.indexOf("{"))); }catch(e){}
    fs.writeFileSync(yanit, r.response||"");
    const red=(r.denied_actions||[]).map(d=>d.action||d.display_name).join(",");
    const hata=typeof r.error==="string"?r.error:(r.error?JSON.stringify(r.error):"");
    console.log([r.status||"?", red, (r.usage&&r.usage.total_tokens)||"", r.conversation_id||"", hata.replace(/[|\n\r]/g," ").slice(0,300)].join("|"));
  ' "$(win "$IS/ham.json")" "$(win "$IS/yanit.txt")" | tr -d '\r' > "$IS/ozet.txt"
  IFS='|' read -r st red TOKEN kim hmesaj < "$IS/ozet.txt"
  echo "agy durum=$st reddedilen=$red token=$TOKEN konusma=$kim çıkış=$kod hata=$hmesaj" >> "$IS/bilgi.txt"
  # Headless kipte izin verilmeyen bir okuma turu yanıtsız bitirir (rastgele olabiliyor); bir kez, daha net uyarıyla yinele.
  if [ "$deneme" = 1 ] && [ -n "$red" ] && [ ! -s "$IS/yanit.txt" ] && [ "$kod" = 0 ]; then
    # yineleme de kota harcar: güncel kotayla yeniden karar (ölçüm ilk okumadan yapılır, iki deneme birlikte sayılır)
    local z=() k2; [ "$ZORLA" = 1 ] && z=(--zorla)
    k2="$(node "$KOTA_JS" --karar "$grup" --tur "$1" --model "$model" "${z[@]}" --once "$(win "$IS/kota-yineleme.json")" 2>&1)"
    echo "yineleme kota kararı: $k2" >> "$IS/bilgi.txt"
    case "$k2" in SEC\ *) ;; *) echo "NOT: yineleme için kota yetmiyor; denenmedi." >&2; break ;; esac
    echo "NOT: Antigravity $red iznini alamadı ve yanıt vermedi; bir kez daha deneniyor." >&2
    printf '\n\n(UYARI: Önceki denemede izin verilmeyen bir okuma yaptın ve tur boşa gitti. YALNIZ şu iki klasördeki dosyaları oku: %s ve %s. Var olmayan dosyayı tahmin edip açmaya çalışma; önce klasörü listele.)\n' "$(win "$KLASOR")" "$(win "$IS")" >> "$IS/istem.md"
    continue
  fi
  break
  done
  okuma_denetle agy
  { [ "$kod" = 3 ] || [ "$kod" = 124 ]; } && sonucu_bas "ZAMAN_ASIMI ($SURE sn)" 3
  if [ "$st" != "SUCCESS" ] || [ "$kod" != 0 ] || [ ! -s "$IS/yanit.txt" ]; then
    # kota sözcükleri yalnız başarısız işte ve yalnız aracın kendi hata çıktısında aranır (yanıt metninde değil)
    printf '%s\n' "$hmesaj" | cat - "$IS/hata.txt" | grep -qiE 'quota|rate.?limit|resource.?exhausted|limit (reached|exceeded)' && sonucu_bas "LIMIT (Antigravity $grup)" 4
    [ -n "$red" ] && sonucu_bas "IZIN_RED ($red izni yok; büyük olasılıkla çalışma klasörü dışını okumak istedi)" 1
    tail -n 3 "$IS/hata.txt"
    sonucu_bas "BOS (agy çıkış $kod, durum $st)" 1
  fi
  [ -n "$red" ] && [ "$HAKEM" = 1 ] && sonucu_bas "SUPHELI (hakem $red iznini alamadı; 'bulgu yok' güvence değildir)" 1
  [ -n "$red" ] && echo "NOT: agy şu izinleri alamadı: $red (yanıt eksik olabilir)."
  supheli_mi && sonucu_bas "SUPHELI (yanıt işi yapamadığını söylüyor; kullanma)" 1
  sonucu_bas "TAMAM (Antigravity $model)" 0
}

# ---------------- Codex (ChatGPT hesapları) ----------------
codex_bir_kez() { # $1 hesap, $2 model
  local ch; ch="$(codex_home "$1")"
  local gargs=() x
  for x in "${GORSELLER[@]}"; do gargs+=(-i "$(win "$x")"); done
  echo "codex: hesap=$1 model=$2 efor=$EFOR yaz=$YAZ klasör=$(win "$KLASOR")" >> "$IS/bilgi.txt"
  rm -f "$IS/yanit.txt"
  # Windows'ta "read-only" kum havuzu okuma komutlarını da engelliyor; çalışan ayar budur.
  GIRDI="$IS/istem.md" CODEX_HOME="$(win "$ch")" cocuk_calistir timeout "$SURE" "${CODEX_EXE:-codex}" exec --ignore-user-config -c 'windows.sandbox="elevated"' -m "$2" \
    -c "model_reasoning_effort=\"$EFOR\"" -s workspace-write -c 'sandbox_workspace_write.network_access=false' \
    -c 'shell_environment_policy.inherit="core"' --skip-git-repo-check -C "$(win "$KLASOR")" "${gargs[@]}" \
    -o "$(win "$IS/yanit.txt")" - > "$IS/log.txt" 2>&1
}

codex_calistir() { # $1 iş türü, $2 varsayılan sınıf, $3 varsayılan efor
  EFOR="${EFOR:-$3}"
  local sinif="${MODEL:-$2}"
  yeni_is "$1"; istem_hazirla codex; yetimleri_temizle
  kota_karar codex "$1" "$sinif:$EFOR"; touch "$IS/.kota-zamani"
  iz_baslat
  local h m kod=1 son=""
  for h in $ADAYLAR; do
    kilit_al "codex-$h" || { echo "NOT: Codex hesap $h meşgul; sonrakine geçiliyor."; son="MESGUL"; continue; }
    if [ "$KOK/maliyet.tsv" -nt "$IS/.kota-zamani" ]; then   # karardan sonra başka bir iş bitti: bu hesabın kotasını yeniden oku
      local z=() kk; [ "$ZORLA" = 1 ] && z=(--zorla)
      kk="$(node "$KOTA_JS" --karar codex --tur "$1" --model "$sinif:$EFOR" --hesap "$h" "${z[@]}" --once "$(win "$IS/kota-once-$h.json")" 2>&1)"
      echo "kota yeniden (hesap $h): $kk" >> "$IS/bilgi.txt"
      case "$kk" in SEC\ *) ;; *) echo "NOT: hesap $h kotası bu arada sınıra indi; sonrakine geçiliyor."; kilit_birak; son="KOTA"; continue ;; esac
      cp "$IS/kota-once-$h.json" "$IS/kota-once.json"   # ölçüm bu hesabın güncel okumasından yapılır
    fi
    SECILEN="$h"; OLC=1; son=""
    for m in $(codex_zincir "$sinif"); do
      model_uygun "$h" "$m" || continue
      codex_bir_kez "$h" "$m"; kod=$?
      if [ "$kod" != 0 ] && grep -qiE 'model_not_found|not supported when using Codex' "$IS/log.txt"; then
        printf '%s\t%s\t%s\n' "$(date +%s)" "$h" "$m" >> "$MODEL_RED"
        echo "NOT: $m hesap $h'de açık değil (24 saat atlanacak); sıradaki model deneniyor." >&2
        son="MODEL_YOK"; continue
      fi
      MODEL_KULLANILAN="$m"; son="CALISTI"; break
    done
    if [ "$son" != CALISTI ]; then OLC=0; kilit_birak; son="${son:-MODEL_YOK}"; continue; fi
    if [ "$kod" != 0 ] && grep -qiE 'hit your usage limit|out of credits|usage limit|at capacity' "$IS/log.txt"; then
      echo "NOT: hesap $h limit / kapasite verdi; varsa sonraki hesaba geçiliyor." >&2
      node "$KOTA_JS" --olc "$(win "$IS/kota-once.json")" --tur "$OLCUM_TUR" --model "$OLCUM_MODEL" --sec "$h" --durum LIMIT >/dev/null 2>&1
      son="LIMIT"; OLC=0; kilit_birak; continue
    fi
    break
  done
  case "$son" in
    MESGUL) sonucu_bas "MESGUL (uygun Codex hesapları meşgul)" 5 ;;
    KOTA) sonucu_bas "KOTA_SINIRI (%$ESIK; Codex hesapları iş beklerken sınıra indi)" 4 ;;
    MODEL_YOK|"") sonucu_bas "MODEL_YOK ($sinif sınıfından hiçbir model uygun hesapta açık değil)" 1 ;;
    LIMIT) sonucu_bas "LIMIT (uygun Codex hesaplarının hepsi limit verdi)" 4 ;;
  esac
  grep -m1 -E '^model:' "$IS/log.txt" >> "$IS/bilgi.txt"
  okuma_denetle codex
  [ "$kod" = 124 ] && sonucu_bas "ZAMAN_ASIMI ($SURE sn)" 3
  if ! grep -qE 'succeeded in' "$IS/log.txt" && grep -qiE 'blocked by policy|failed to launch setup helper|Failed to create unified exec process' "$IS/log.txt"; then
    sonucu_bas "SANDBOX (Codex hiçbir komutu çalıştıramadı; yanıtı kullanma)" 1
  fi
  if [ "$kod" != 0 ] || [ ! -s "$IS/yanit.txt" ]; then
    grep -iE 'error' "$IS/log.txt" | tail -n 3
    sonucu_bas "BOS (codex çıkış $kod)" 1
  fi
  if [ "$HAKEM" = 1 ] && ! grep -qE 'succeeded in' "$IS/log.txt"; then
    sonucu_bas "SUPHELI (hakem hiçbir dosya okumadan yanıt verdi)" 1
  fi
  TOKEN="$(grep -A1 -i '^tokens used' "$IS/log.txt" | tail -n 1 | tr -dc '0-9')"
  supheli_mi && sonucu_bas "SUPHELI (yanıt işi yapamadığını söylüyor; kullanma)" 1
  sonucu_bas "TAMAM (Codex hesap $SECILEN, $MODEL_KULLANILAN, efor $EFOR)" 0
}

# ---------------- Hakem ----------------
fark_hazirla() { # -> $IS/fark.diff, $IS/dislanan.txt
  local fark="$IS/fark.diff" taban="HEAD" f yol
  git -C "$KLASOR" rev-parse --is-inside-work-tree >/dev/null 2>&1 || hata "kod hakemi bir git deposunda çalışır (--klasor); belge için --dosya"
  if [ -n "$TEMEL" ]; then
    git -C "$KLASOR" rev-parse --verify --quiet "${TEMEL}^{commit}" >/dev/null || hata "--temel geçerli bir commit değil: $TEMEL"
    taban="$TEMEL"
  fi
  git -C "$KLASOR" diff "$taban" -- . "${DISLA[@]}" > "$fark" || hata "git diff $taban çalışmadı"
  # izlenmeyen (yeni, git add yapılmamış) metin dosyaları da farka girer
  while IFS= read -r -d '' f; do
    yol="$KLASOR/$f"
    if [ "$(wc -c < "$yol")" -le 200000 ] && grep -Iq . "$yol" 2>/dev/null; then
      git -C "$KLASOR" diff --no-index -- /dev/null "$f" >> "$fark"
    else
      echo "$f (büyük ya da ikili; farka konmadı)" >> "$IS/dislanan.txt"
    fi
  done < <(git -C "$KLASOR" ls-files --others --exclude-standard -z -- . "${DISLA[@]}")
  # gizlilik nedeniyle dışlananların ADLARI hakeme söylenir (açmasın, "eksik" sanmasın)
  { git -C "$KLASOR" diff --name-only "$taban" -- .; git -C "$KLASOR" ls-files --others --exclude-standard -- .; } 2>/dev/null | sort -u > "$IS/.tumu"
  { git -C "$KLASOR" diff --name-only "$taban" -- . "${DISLA[@]}"; git -C "$KLASOR" ls-files --others --exclude-standard -- . "${DISLA[@]}"; } 2>/dev/null | sort -u > "$IS/.dahil"
  comm -23 "$IS/.tumu" "$IS/.dahil" | sed 's/$/ (gizlilik nedeniyle dışlandı)/' >> "$IS/dislanan.txt"
  if [ ! -s "$fark" ]; then
    rm -f "$fark"
    [ -n "$TEMEL" ] && hata "$TEMEL ile çalışma ağacı arasında incelenecek fark yok"
    hata "incelenecek commit'lenmemiş değişiklik yok. Commit'lenmiş işi incelemek için: --temel <işten önceki commit> (ör. HEAD~1)"
  fi
  gizli_denetle "$fark" fark sil
  local satir; satir=$(wc -l < "$fark")
  [ "$satir" -gt 4000 ] && echo "UYARI: fark $satir satır; hakem için büyük. --temel ile daralt ya da --odak ver."
  return 0
}

hakem_istemi() { # $1 agy|codex
  local odak="" dis="" sablon dosyalar="" d i=0 h
  [ -n "$ODAK" ] && odak="Özellikle bak: $ODAK"
  [ -s "$IS/dislanan.txt" ] && dis="Farka konmayan dosyalar (açma): $(tr '\n' ';' < "$IS/dislanan.txt")"
  if [ "${#DOSYALAR[@]}" -gt 0 ]; then
    sablon="$SABLON/plan-hakemi.md"
    for d in "${DOSYALAR[@]}"; do
      i=$((i + 1)); h="$IS/belge-$i-$(basename "$d")"; cp "$d" "$h"; gizli_denetle "$h" belge sil
      dosyalar="$dosyalar- $(win "$h")"$'\n'
    done
  else
    sablon="$SABLON/kod-hakemi.md"
  fi
  FARK_W="$(win "$IS/fark.diff")" DEPO_W="$(win "$KLASOR")" ODAK_S="$odak" DIS_S="$dis" DOSYA_S="$dosyalar" OKUMA_S="$(okuma_kurali "$1")" node -e '
    const fs=require("fs"); const e=process.env; let t=fs.readFileSync(process.argv[1],"utf8");
    for (const [k,v] of [["FARK",e.FARK_W],["DEPO",e.DEPO_W],["ODAK",e.ODAK_S],["DISLANAN",e.DIS_S],["DOSYALAR",e.DOSYA_S],["OKUMA",e.OKUMA_S]]) t=t.split("{{"+k+"}}").join(v||"");
    fs.writeFileSync(process.argv[2],t);' "$(win "$sablon")" "$(win "$IS/istem.md")"
}

hakem_devam_istemi() {
  local d i=0 h dosyalar=""
  for d in "${DOSYALAR[@]}"; do   # belge hakeminde güncel kopyalar yeniden alınır
    i=$((i + 1)); h="$IS/belge-$i-$(basename "$d")"; cp "$d" "$h"; gizli_denetle "$h" belge sil
    dosyalar="$dosyalar $(win "$h")"
  done
  {
    echo "İKİNCİ TUR. Claude önceki bulgularını doğruladı ve düzeltme yaptı."
    [ -s "$IS/fark.diff" ] && echo "Güncel fark: $(win "$IS/fark.diff")"
    [ -n "$dosyalar" ] && echo "Belgelerin güncel hâli (eski kopyaları değil bunları oku):$dosyalar"
    [ -n "$ODAK" ] && echo "Claude'un notu: $ODAK"
    echo "Yalnız ÇÖZÜLMEMİŞ önceki bulguları ve düzeltmenin getirdiği YENİ hataları önceki biçimle yaz; çözülenleri ve Claude'un reddettiklerini tekrarlama. Hiçbir dosyayı değiştirme, terminal komutu çalıştırma. Hiç kalmadıysa yalnız: BULGU YOK"
  } > "$IS/istem.md"
}

ALT_ARGS=()
alt_argumanlar() { # ikili / auto: alt hakeme özgün argümanlar (--kim / --ad hariç)
  local i=0 x; ALT_ARGS=()
  while [ $i -lt ${#ORIJINAL[@]} ]; do
    x="${ORIJINAL[$i]}"
    case "$x" in --kim|--ad) i=$((i + 2)); continue ;; esac
    [ $i = 0 ] && [ "$x" = hakem ] && { i=1; continue; }
    ALT_ARGS+=("$x"); i=$((i + 1))
  done
}
ikili_kod() { # iki alt hakemin çıkışından tek çıkış: biri TAMAM ise 0; yoksa 6 > 4 > 3 > 5 > diğeri
  local k; [ "$1" = 0 ] || [ "$2" = 0 ] && return 0
  for k in 6 4 3 5; do { [ "$1" = $k ] || [ "$2" = $k ]; } && return $k; done
  return "$1"
}

hakem() {
  if [ "$KIM" = ikili ]; then   # Gemini ve Codex aynı anda (farklı aileler); iki sonuç tek çıktıda
    local k1 k2 p1 p2; GECICI="$(mktemp -d)"; alt_argumanlar
    # alt betikler doğrudan arka planda: PID'leri betiğin kendisi; kapanışta TERM alıp kendi yan süreçlerini temizlerler
    # --ad verildiyse alt işlere de taşınır (arayüz iş klasörünü bu addan bulur ve durdurur)
    bash "$0" hakem --kim gemini --ad "${AD:-hakem}-gemini" "${ALT_ARGS[@]}" > "$GECICI/g" 2>&1 & p1=$!
    bash "$0" hakem --kim codex --ad "${AD:-hakem}-codex" "${ALT_ARGS[@]}" > "$GECICI/c" 2>&1 & p2=$!
    ALTLAR=("$p1" "$p2")
    wait $p1; k1=$?; wait $p2; k2=$?; ALTLAR=()
    echo "===== GEMINI (çıkış $k1) ====="; cat "$GECICI/g"; echo; echo "===== CODEX (çıkış $k2) ====="; cat "$GECICI/c"
    ikili_kod "$k1" "$k2"; exit $?
  fi
  if [ "$KIM" = auto ]; then   # sırayla Gemini -> Codex -> Antigravity Claude; kullanılamazsa sonrakine
    local k=1 s p; GECICI="$(mktemp -d)"; alt_argumanlar
    for s in gemini codex claude; do
      bash "$0" hakem --kim "$s" --ad "${AD:-hakem}-$s" "${ALT_ARGS[@]}" > "$GECICI/c" 2>&1 & p=$!
      ALTLAR=("$p"); wait $p; k=$?; ALTLAR=()
      case "$k" in 0|2|3|6) cat "$GECICI/c"; exit "$k" ;; esac
      echo "NOT: $s hakem kullanılamadı (çıkış $k, $(grep -m1 '^DURUM:' "$GECICI/c")); sıradaki deneniyor."
    done
    cat "$GECICI/c"; exit "$k"
  fi
  HAKEM=1; yeni_is "hakem-$KIM"
  local tur="hakem" ozel=agy; [ "${#DOSYALAR[@]}" -gt 0 ] && tur="plan-hakem"; [ "$KIM" = codex ] && ozel=codex
  if [ -n "$DEVAM" ]; then
    [ "$KIM" = codex ] && hata "--devam yalnız Antigravity hakemlerinde (gemini/claude); Codex'te yeni hakem çalıştır"
    CONV="$(grep -o 'konusma=[^ ]*' "$DEVAM/bilgi.txt" 2>/dev/null | tail -n 1 | cut -d= -f2)"
    [ -n "$CONV" ] || hata "önceki iş klasöründe konuşma kimliği yok: $DEVAM"
    [ -z "$MODEL" ] && MODEL="$(grep -o 'model=[^ ]*' "$DEVAM/bilgi.txt" | head -n 1 | cut -d= -f2)"
    [ "${#DOSYALAR[@]}" -gt 0 ] || fark_hazirla
    hakem_devam_istemi; tur="$tur-devam"
  elif [ "${#DOSYALAR[@]}" -gt 0 ]; then
    hakem_istemi "$ozel"
  else
    fark_hazirla; hakem_istemi "$ozel"
  fi
  case "$KIM" in
    gemini) if [ "$KRITIK" = 1 ]; then agy_calistir "$tur" gemini-4-carbon high; else agy_calistir "$tur" gemini-4-neon high; fi ;;
    claude) if [ "$KRITIK" = 1 ]; then agy_calistir "$tur" claude-opus-5-5 high; else agy_calistir "$tur" claude-sonnet-5-5 high; fi ;;
    codex)  if [ "$KRITIK" = 1 ]; then codex_calistir "$tur" guclu xhigh; else codex_calistir "$tur" guclu high; fi ;;
  esac
}

devam() {
  { [ -n "$IS_ARG" ] && [ -f "$IS_ARG/bilgi.txt" ]; } || hata "--is <önceki iş klasörü> gerekli"
  CONV="$(grep -o 'konusma=[^ ]*' "$IS_ARG/bilgi.txt" | tail -n 1 | cut -d= -f2)"
  [ -n "$CONV" ] || hata "bu iş Antigravity işi değil ya da konuşma kimliği yok (Codex işleri sürdürülemez)"
  [ -z "$MODEL" ] && MODEL="$(grep -o 'model=[^ ]*' "$IS_ARG/bilgi.txt" | head -n 1 | cut -d= -f2)"
  agy_calistir devam gemini-4-neon medium
}

isabet() { # Claude hakem bulgularını doğruladıktan sonra kaydeder; rapor hangi hakemin ne kadar isabetli olduğunu gösterir
  { [ -n "$IS_ARG" ] && [ -f "$IS_ARG/bilgi.txt" ]; } || hata "--is <hakem iş klasörü> gerekli"
  local m; m="$(grep -o 'model=[^ ]*' "$IS_ARG/bilgi.txt" | tail -n 1 | cut -d= -f2)"
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(basename "$IS_ARG")" "${m:-?}" "$DOGRU" "$YANLIS" "$EMIN" >> "$KOK/isabet.tsv"
  echo "kaydedildi: ${m:-?} doğru $DOGRU, yanlış $YANLIS, emin değil $EMIN"
}

case "$komut" in
  kota)    node "$KOTA_JS" ;;
  kota-json) node "$KOTA_JS" --json ;;   # arayüz için
  rapor)   node "$KOTA_JS" --rapor --gun "${GUN:-7}" ;;
  temizle) temizle "${GUN:-14}"; echo "$(win "$ISLER") içinde ${GUN:-14} günden eski işler silindi." ;;
  isabet)  isabet ;;
  hakem)   hakem ;;
  devam)   devam ;;
  arastir) # web işi: klasör verilmediyse boş klasörde çalışır (bulunulan proje dış modele açılmasın)
    [ "$KLASOR_VERILDI" = 1 ] || { KLASOR="$KOK/bos"; mkdir -p "$KLASOR"; }
    SABLON_EK=arastir; agy_calistir arastir gemini-4-hydrogen medium ;;
  tara)    SABLON_EK=tara;    agy_calistir tara gemini-4-hydrogen medium ;;
  gorsel-bak)
    [ "${#GORSELLER[@]}" -gt 0 ] || hata "--gorsel <resim> gerekli"
    a=(); i=1
    while [ $i -lt ${#ORIJINAL[@]} ]; do a+=("${ORIJINAL[$i]}"); i=$((i + 1)); done
    [ "$KLASOR_VERILDI" = 1 ] || { mkdir -p "$KOK/bos"; a+=(--klasor "$KOK/bos"); }   # görsel iş klasörüne kopyalanır; proje gerekmez
    bash "$0" codex --sablon gorsel --ad gorsel-bak "${a[@]}" <&0 & p=$!; ALTLAR=("$p"); wait $p; k=$?; ALTLAR=()
    { [ "$k" = 4 ] || [ "$k" = 5 ]; } || exit "$k"
    echo "NOT: Codex kullanılamadı (çıkış $k); görsel Gemini Neon'a veriliyor."
    b=(); i=0
    while [ $i -lt ${#a[@]} ]; do case "${a[$i]}" in --model|--efor|--hesap) i=$((i + 2)) ;; *) b+=("${a[$i]}"); i=$((i + 1)) ;; esac; done
    bash "$0" gemini --sablon gorsel --ad gorsel-bak "${b[@]}" --model neon --efor medium <&0 & p=$!; ALTLAR=("$p"); wait $p; exit $? ;;
  gemini)  agy_calistir gemini gemini-4-neon medium ;;
  claude)  agy_calistir claude claude-sonnet-5-5 medium ;;
  codex)   if [ "$SABLON_EK" = gorsel ]; then codex_calistir gorsel-bak gorsel medium; else codex_calistir codex normal medium; fi ;;
  *) sed -n '2,20p' "$0"; exit 2 ;;
esac
