#!/usr/bin/env node
"use strict";
// Ortak Zeka: kotaları CANLI ve SALT OKUYARAK gösterir, iş öncesi karar verir, iş sonrası harcamayı ölçer.
//   node kota.cjs [--json] [--yalniz codex|agy]                      -> durum
//   node kota.cjs --karar codex|gemini|claude --tur <t> --model <m> [--hesap auto|1|2|...] [--zorla] --once <dosya>
//        -> "SEC <aday1> [aday2] | <tahmin 5s> <tahmin haftalık> [ZORLANDI]"  ya da  "RED <mesaj>"
//   node kota.cjs --olc <once> --tur <t> --model <m> --sec <hesap|grup> --durum <d> --sure <sn> --token <n>
//   node kota.cjs --rapor [--gun 7]
// Codex: `codex app-server` (stdio JSON-RPC), yalnız account/rateLimits/read. Antigravity: `agy -p /usage --output-format json`.
// auth.json'a dokunmaz; sıfırlama hakkı KULLANMAZ (yalnız kullanıcının her seferki izniyle, elle).
const { spawn, execFileSync } = require("child_process");
const os = require("os");
const path = require("path");
const fs = require("fs");

// Codex hesap klasörleri ortak.sh'tan (ayar.sh CODEX_HESAPLAR, satır satır); yoksa yalnız ~/.codex. Hesap numarası 1'den başlar.
const HOMES = {};
(process.env.ORTAK_ZEKA_CODEX_HOMES_WIN || path.join(os.homedir(), ".codex")).split(String.fromCharCode(10)).map((x) => x.trim()).filter(Boolean).forEach((h, i) => { HOMES[i + 1] = h; });
const AGY = process.env.AGY_WIN || path.join(os.homedir(), ".gemini", "bin", "agy.exe");
const KOK = process.env.ORTAK_ZEKA_KOK_WIN || path.join(os.homedir(), ".ortak-zeka");
const MALIYET = path.join(KOK, "maliyet.tsv");
const ISABET = path.join(KOK, "isabet.tsv");
// Kota kuralı: 5 saatlik VE haftalık kotanın en az ESIK (varsayılan %15) kalır; yalnız --zorla ile aşılır.
const ESIK = Number(process.env.ORTAK_ZEKA_ESIK || 15);
const arg = (ad, varsay = "") => { const i = process.argv.indexOf(ad); return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : varsay; };
const var_ = (ad) => process.argv.includes(ad);
const p2 = (n) => String(n).padStart(2, "0");
const zaman = (ms) => { if (!ms) return "?"; const d = new Date(ms); return `${p2(d.getDate())}.${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const sayi = (x) => typeof x === "number" && Number.isFinite(x);
const yuv = (x) => Math.round(x * 10) / 10;

function codexExe() {
  if (process.env.CODEX_EXE) return process.env.CODEX_EXE;
  try {
    const loc = execFileSync("powershell.exe", ["-NoProfile", "-Command", "(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation"], { encoding: "utf8" }).trim();
    const exe = path.join(loc, "app", "resources", "codex.exe");
    if (loc && fs.existsSync(exe)) return exe;
  } catch { /* paket yok: npm codex'e düş */ }
  return "codex";
}

// Codex pencereleri süresine göre eşlenir (300 dk = 5 saatlik, 10080 dk = haftalık); süre yoksa primary/secondary sırası.
function pencereler(rl) {
  const l = [rl.primary, rl.secondary].filter(Boolean);
  const sure = (w) => w.windowDurationMins ?? w.window_minutes;
  let b5 = l.find((w) => sure(w) && sure(w) <= 600), h = l.find((w) => sure(w) && sure(w) >= 1440);
  if (!b5 && !h) { b5 = rl.primary; h = rl.secondary; }
  return { b5, h };
}

function okuCodex(hesap, exe) {
  return new Promise((coz) => {
    const kimlik = { saglayici: "codex", id: String(hesap), ad: `Codex hesap ${hesap}` };
    const home = HOMES[hesap];
    if (!fs.existsSync(path.join(home, "auth.json"))) return coz({ ...kimlik, hata: "giriş yok" });
    // npm yedeği Windows'ta codex.cmd'dir; .cmd ancak kabukla başlar.
    const kabuk = exe === "codex" || /\.(cmd|bat)$/i.test(exe);
    const p = spawn(exe, ["app-server"], { env: { ...process.env, CODEX_HOME: home }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, shell: kabuk });
    let buf = "", bitti = false;
    const son = (v) => { if (bitti) return; bitti = true; clearTimeout(t); try { p.stdin.end(); } catch { /* */ } setTimeout(() => { try { p.kill(); } catch { /* */ } }, 2000); coz(v); };
    const t = setTimeout(() => son({ ...kimlik, hata: "45 sn içinde yanıt yok" }), 45000);
    p.on("error", (e) => son({ ...kimlik, hata: e.message }));
    p.on("exit", (c) => son({ ...kimlik, hata: `app-server erken kapandı (${c})` }));
    p.stdin.on("error", () => { /* süreç kapandıysa exit olayı sonucu verir */ });
    p.stdout.on("data", (d) => {
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const satir = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        let m;
        try { m = JSON.parse(satir); } catch { continue; }
        if (m.id === 1 && m.error) return son({ ...kimlik, hata: m.error.message });
        if (m.id === 1 && m.result !== undefined) {
          p.stdin.write(JSON.stringify({ method: "initialized" }) + "\n");
          p.stdin.write(JSON.stringify({ id: 2, method: "account/rateLimits/read", params: {} }) + "\n");
        } else if (m.id === 2) {
          if (m.error) return son({ ...kimlik, hata: m.error.message });
          const rl = (m.result && m.result.rateLimits) || {};
          const c = m.result && m.result.rateLimitResetCredits;
          const { b5, h } = pencereler(rl);
          const kalan = (w) => (w && sayi(w.usedPercent) ? 100 - w.usedPercent : null);
          const ne = (w) => (w && sayi(w.resetsAt) ? w.resetsAt * 1000 : null);
          son({ ...kimlik, b5: kalan(b5), b5_sifir: ne(b5), h: kalan(h), h_sifir: ne(h), sifirlama_hakki: c ? c.availableCount : null });
        }
      }
    });
    p.stdin.write(JSON.stringify({ id: 1, method: "initialize", params: { clientInfo: { name: "ortak-zeka-kota", version: "2.0.0" }, capabilities: { experimentalApi: true } } }) + "\n");
  });
}

function okuAgy() {
  const temel = (grup) => ({ saglayici: "agy", id: grup, ad: `Antigravity ${grup === "gemini" ? "Gemini" : "Claude"}` });
  if (!fs.existsSync(AGY)) return ["gemini", "claude"].map((g) => ({ ...temel(g), hata: "agy bulunamadı" }));
  let r;
  try {
    const cikti = execFileSync(AGY, ["-p", "/usage", "--output-format", "json"], { cwd: os.tmpdir(), encoding: "utf8", timeout: 90000, windowsHide: true });
    r = JSON.parse(cikti.slice(cikti.indexOf("{")));
  } catch (e) {
    return ["gemini", "claude"].map((g) => ({ ...temel(g), hata: String(e.message || e).split("\n")[0].slice(0, 200) }));
  }
  const gruplar = (r.command && r.command.data && r.command.data.groups) || [];
  return gruplar.map((g) => {
    const grup = /gemini/i.test(g.name) ? "gemini" : /claude/i.test(g.name) ? "claude" : g.name;
    const kova = (w) => (g.buckets || []).find((b) => b.window === w || String(b.id).endsWith(w === "weekly" ? "weekly" : "5h"));
    const kalan = (b) => (b && sayi(b.remaining_fraction) ? yuv(b.remaining_fraction * 100) : null);
    const ne = (b) => (b && b.reset_time ? Date.parse(b.reset_time) : null);
    const b5 = kova("5h"), bh = kova("weekly");
    return { ...temel(grup), b5: kalan(b5), b5_sifir: ne(b5), h: kalan(bh), h_sifir: ne(bh) };
  });
}

async function oku(kim, hesap = "auto") {
  if (kim === "codex") {
    const exe = codexExe();
    const hs = hesap === "auto" ? Object.keys(HOMES).map(Number) : [Number(hesap)].filter((h) => HOMES[h]);
    const l = [];
    for (const h of hs) l.push(await okuCodex(h, exe)); // sırayla: iki app-server aynı anda açılmasın
    return l;
  }
  const a = okuAgy();
  return kim === "agy" ? a : a.filter((r) => r.id === kim);
}

// ---------------- tahmin: aynı sağlayıcı + iş türü + model; aşırı uçları at, kalanların en büyüğü + 1 puan pay ----------------
function satirlar(dosya) {
  try { return fs.readFileSync(dosya, "utf8").trim().split("\n").filter(Boolean).map((s) => s.split("\t")); } catch { return []; }
}
// Hemen düşen işler (limit, meşgul, model yok, kum havuzu) ~%0 harcar: ortancayı düşürüp gerçek yüksek ölçümü
// "aşırı uç" diye attırmasın diye tahminde sayılmaz (ortak denetim).
const HIZLI_HATA = new Set(["LIMIT", "MESGUL", "MODEL_YOK", "SANDBOX", "KOTA_SINIRI", "KOTA_OKUNAMADI"]);
function tahmin(saglayici, tur, model) {
  // başarısız ve %1'den az harcamış işler de (erken BOS gibi) sayılmaz; çok harcayıp başarısız olan sayılır
  const hepsi = satirlar(MALIYET).filter((s) => !HIZLI_HATA.has(s[7]) && !(s[7] !== "TAMAM" && +s[5] < 1));
  const uyan = hepsi.filter((s) => s[1] === saglayici && s[3] === tur && s[4] === model).slice(-7);
  if (!uyan.length) {
    const ayni = hepsi.filter((s) => s[1] === saglayici && s[4] === model).slice(-7); // tür ölçülmediyse aynı model
    if (!ayni.length) return { b5: saglayici === "codex" ? 5 : 6, h: 3, olcum: 0 };
    return tahminDiziden(ayni);
  }
  return tahminDiziden(uyan);
}
function tahminDiziden(l) {
  const sec = (i) => {
    const v = l.map((s) => +s[i]).filter((x) => sayi(x) && x >= 0).sort((a, b) => a - b);
    if (!v.length) return 0;
    const ort = v[Math.floor(v.length / 2)];
    const temiz = v.length >= 3 && ort > 0 ? v.filter((x) => x <= ort * 3) : v; // başka kullanımın şişirdiği tek ölçüm atılır
    return yuv(Math.max(...temiz) + 1);
  };
  return { b5: sec(5), h: sec(6), olcum: l.length };
}

const yeter = (r, t) => !r.hata && sayi(r.b5) && sayi(r.h) && r.b5 - t.b5 >= ESIK && r.h - t.h >= ESIK;
const satirYaz = (r) => `${r.ad}: 5 saatlik %${r.b5 ?? "?"} (sıfırlanma ${zaman(r.b5_sifir)}), haftalık %${r.h ?? "?"} (sıfırlanma ${zaman(r.h_sifir)})`;

async function karar() {
  const kim = arg("--karar"), tur = arg("--tur", "genel"), model = arg("--model", "varsayilan"), hesap = arg("--hesap", "auto");
  const durum = await oku(kim, hesap);
  fs.writeFileSync(arg("--once"), JSON.stringify(durum));
  const t = tahmin(kim === "codex" ? "codex" : "agy", tur, model);
  const okunan = durum.filter((r) => !r.hata && sayi(r.b5) && sayi(r.h));
  if (!okunan.length) { console.log(`RED OKUNAMADI ${durum.map((r) => `${r.ad}: ${r.hata || "pencere bilgisi yok"}`).join("; ")}`); return; }
  // Uygunlar arasında haftalık penceresi en önce sıfırlanacak hesap önce kullanılır (yoksa boşa gider).
  const uygun = okunan.filter((r) => yeter(r, t)).sort((a, b) => (a.h_sifir || 9e15) - (b.h_sifir || 9e15) || Math.min(b.b5, b.h) - Math.min(a.b5, a.h));
  if (uygun.length) { console.log(`SEC ${uygun.map((r) => r.id).join(" ")} | ${t.b5} ${t.h}`); return; }
  if (var_("--zorla")) {
    const z = okunan.filter((r) => r.b5 > 0 && r.h > 0).sort((a, b) => Math.min(b.b5, b.h) - Math.min(a.b5, a.h));
    if (z.length) { console.log(`SEC ${z.map((r) => r.id).join(" ")} | ${t.b5} ${t.h} ZORLANDI`); return; }
  }
  console.log(`RED Kullanım limitiniz %${ESIK} sınırına geldi (bu iş tahminen 5 saatlikten %${t.b5}, haftalıktan %${t.h} harcar; ${t.olcum} ölçüm). ${okunan.map(satirYaz).join("; ")}. Kullanılmadı; kullanıcı açıkça zorlamadıkça bekle ya da başka sağlayıcıya geç.`);
}

async function olc() {
  let once = [];
  try { once = JSON.parse(fs.readFileSync(arg("--olc"), "utf8")); } catch { return; }
  const sec = arg("--sec"), tur = arg("--tur", "genel"), model = arg("--model", "varsayilan");
  const o = once.find((r) => r.id === sec && !r.hata);
  if (!o) return;
  const simdi = (await oku(o.saglayici === "codex" ? "codex" : sec, o.saglayici === "codex" ? sec : "auto")).find((r) => r.id === sec);
  if (!simdi || simdi.hata || !sayi(simdi.b5) || !sayi(simdi.h) || !sayi(o.b5) || !sayi(o.h)) { console.log("ölçüm yapılamadı"); return; }
  const d5 = yuv(o.b5 - simdi.b5), dh = yuv(o.h - simdi.h);
  console.log(`harcanan 5s %${d5}, haftalık %${dh}; kalan 5s %${simdi.b5}, haftalık %${simdi.h}`);
  // pencere iş sırasında sıfırlandıysa (eksi fark ya da sıfırlanma anı değiştiyse) ölçüm yazılmaz
  if (d5 < 0 || dh < 0 || (o.b5_sifir && simdi.b5_sifir && Math.abs(o.b5_sifir - simdi.b5_sifir) > 3600e3)) return;
  fs.mkdirSync(KOK, { recursive: true });
  fs.appendFileSync(MALIYET, [new Date().toISOString(), o.saglayici, `${o.saglayici}-${sec}`, tur, model, d5, dh, arg("--durum", "?"), arg("--sure", ""), arg("--token", "")].join("\t") + "\n");
}

function rapor() {
  const gun = Number(arg("--gun", "7"));
  const sinir = Date.now() - gun * 864e5;
  const m = satirlar(MALIYET).filter((s) => Date.parse(s[0]) >= sinir);
  const g = {};
  for (const s of m) {
    const k = `${s[2]} ${s[3]} ${s[4]}`;
    const x = (g[k] = g[k] || { n: 0, tamam: 0, b5: 0, h: 0, b5max: 0 });
    x.n++; if (s[7] === "TAMAM") x.tamam++; x.b5 += +s[5] || 0; x.h += +s[6] || 0; x.b5max = Math.max(x.b5max, +s[5] || 0);
  }
  console.log(`Son ${gun} gün, ${m.length} iş (kaynak/iş/model: adet, başarılı, toplam 5s %, en büyük 5s %, toplam haftalık %)`);
  for (const [k, x] of Object.entries(g).sort((a, b) => b[1].b5 - a[1].b5)) console.log(`  ${k}: ${x.n} iş, ${x.tamam} TAMAM, 5s %${yuv(x.b5)} (en çok %${x.b5max}), haftalık %${yuv(x.h)}`);
  const i = satirlar(ISABET).filter((s) => Date.parse(s[0]) >= sinir);
  if (i.length) {
    const h = {};
    for (const s of i) { const x = (h[s[2]] = h[s[2]] || { d: 0, y: 0, e: 0 }); x.d += +s[3] || 0; x.y += +s[4] || 0; x.e += +s[5] || 0; }
    console.log("Hakem isabeti (Claude'un doğrulamasına göre: doğru / yanlış / emin değil):");
    for (const [k, x] of Object.entries(h)) console.log(`  ${k}: ${x.d} / ${x.y} / ${x.e}  (isabet %${x.d + x.y ? Math.round((100 * x.d) / (x.d + x.y)) : "?"})`);
  }
}

(async () => {
  if (var_("--karar")) return karar();
  if (var_("--olc")) return olc();
  if (var_("--rapor")) return rapor();
  const yalniz = arg("--yalniz");
  const sonuc = [];
  if (yalniz !== "agy") sonuc.push(...(await oku("codex")));
  if (yalniz !== "codex") sonuc.push(...(await oku("agy")));
  for (const r of sonuc) r.sinira = !r.hata && sayi(r.b5) && sayi(r.h) ? yuv(Math.min(r.b5, r.h) - ESIK) : null;
  if (var_("--json")) { console.log(JSON.stringify(sonuc)); return; }
  for (const r of sonuc) {
    if (r.hata) { console.log(`${r.ad}: OKUNAMADI (${r.hata})`); continue; }
    const hak = r.saglayici === "codex" ? `, sıfırlama hakkı ${r.sifirlama_hakki ?? "?"} (yalnız kullanıcı izniyle, elle)` : "";
    const d = r.sinira > 0 ? `%${ESIK} sınırına %${r.sinira} var` : `%${ESIK} SINIRINDA, kullanılmaz`;
    console.log(`${satirYaz(r)}${hak} -> ${d}`);
  }
})();
