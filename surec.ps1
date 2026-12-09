$ProgressPreference = 'SilentlyContinue'
# Ortak Zeka: dış yapay zeka süreçlerini iş klasörü yoluna göre bulur (komut satırlarında iş klasörü geçer).
# ortak.sh bunu -EncodedCommand ile çalıştırır (stdin ile çok satırlı bloklar işlenmiyor); parametre ortam değişkeniyle:
#   ORTAK_OLDUR=<iş klasörünün Windows yolu>  -> o işin bütün yan süreçlerini kapatır
#   ORTAK_LISTELE=1                           -> "<winpid> <sahip bash pid>" satırları (yetim temizliği için)
# YALNIZ dış araç süreçlerine bakılır: bash / powershell asla (yol, onları çağıran komutta da geçebilir; denemede
# bu yüzden çağıran kabuk kapandı).
# İş kökü ortak.sh'tan gelir (ORTAK_ZEKA_KOK_WIN; ORTAK_ZEKA_KOK ile değiştirilebilir). Karşılaştırma büyük/küçük harf duyarsız.
$kok = $env:ORTAK_ZEKA_KOK_WIN
if (-not $kok) { $kok = Join-Path $env:USERPROFILE '.ortak-zeka' }
$isler = ($kok.TrimEnd('\') + '\isler\').ToLower()
$adlar = @('agy.exe', 'codex.exe', 'node.exe', 'timeout.exe')
$hepsi = Get-CimInstance Win32_Process | Where-Object {
  $adlar -contains $_.Name.ToLower() -and $_.CommandLine -and $_.CommandLine.ToLower().Contains($isler) -and $_.ProcessId -ne $PID
}
if ($env:ORTAK_OLDUR) {
  $hedef = $env:ORTAK_OLDUR.ToLower()
  $hepsi | Where-Object { $_.CommandLine.ToLower().Contains($hedef) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
} elseif ($env:ORTAK_LISTELE) {
  $desen = [regex]::Escape($isler) + '[^\\"\s]*-(\d+)'
  foreach ($p in $hepsi) { if ($p.CommandLine.ToLower() -match $desen) { "{0} {1}" -f $p.ProcessId, $Matches[1] } }
}
