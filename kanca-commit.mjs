// Ortak Zeka: "git commit" öncesi hatırlatma (PreToolUse kancası, Bash). Commit'i ENGELLEMEZ; yalnız Claude'a not düşer.
// Kurulum: ~/.claude/settings.json -> hooks.PreToolUse, matcher "Bash", if "Bash(git commit*)",
//          command: node "<bu dosyanın yolu>"
let girdi = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (p) => (girdi += p));
process.stdin.on("end", () => {
  let komut = "";
  try { komut = JSON.parse(girdi)?.tool_input?.command || ""; } catch { /* okunamazsa sessiz geç */ }
  if (!/\bgit\b[^\n]*\bcommit\b/.test(komut)) return;
  const not =
    "Ortak Zeka hatırlatması: bu commit anlamlı bir kod değişikliği mi (güvenlik, ödeme, sipariş/stok, veri silme, " +
    "çok dosyalı ya da ~40+ satır)? Öyleyse ve bu değişiklik için henüz hakem çalıştırılmadıysa, commit'ten önce " +
    "`bash ~/.claude/skills/ortak-zeka/ortak.sh hakem --klasor <depo>` çalıştır (kritikse `--kim ikili --kritik`), bulguları doğrula. " +
    "Küçük iş, belge, ara kayıt (wip) ya da hakemi zaten yapılmış iş ise bu notu yok say ve devam et.";
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: not } }));
});
