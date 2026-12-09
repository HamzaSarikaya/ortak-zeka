# Ortak Zeka kişisel ayarları — örnek.
# Kopyala: mkdir -p ~/.ortak-zeka && cp ayar.ornek.sh ~/.ortak-zeka/ayar.sh   (depoya girmez; ortak.sh her çalışmada okur)

ESIK=15                                          # her hesapta 5 saatlik VE haftalık kotanın en az %ESIK'i kalır
CODEX_HESAPLAR=("$HOME/.codex")                  # birden çok ChatGPT hesabı: ("$HOME/.codex" "$HOME/.codex-2")
                                                 # ikinci hesaba giriş: CODEX_HOME=~/.codex-2 codex login
HAKEM_VARSAYILAN=gemini                          # yalnız Codex kuruluysa: codex (gemini|codex|claude|ikili|auto)
# AGY="$HOME/.gemini/bin/agy.exe"               # Antigravity CLI başka yerdeyse TAM .exe yolu
# CODEX_EXE="/c/yol/codex.exe"                  # codex PATH'te değilse tam yolu
# Kendi projelerine özgü gizli değer adları (grep -E); eşleşen satır dış modele gönderilmez:
EK_GIZLI=''                                      # ör. 'MYSHOP_[A-Z_]*(KEY|SECRET)[[:space:]]*=|ADMIN_URL[[:space:]]*='
