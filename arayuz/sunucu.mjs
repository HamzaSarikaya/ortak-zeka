#!/usr/bin/env node
// Ortak Zeka arayüzü: bağımlılıksız yerel sunucu. Yalnız 127.0.0.1'de dinler.
//   node arayuz/sunucu.mjs [--port 4317] [--ac]     (--ac: tarayıcıyı açar)
// Güvenlik: her /api isteği X-Ortak-Anahtar başlığı ister (anahtar ~/.ortak-zeka/arayuz-anahtar, adres #anahtar=… ile verilir);
// Host ve Origin yalnız bu sunucu olabilir (DNS yeniden bağlama ve başka sitelerin istek atması engellenir). İş başlatmak yalnız
// izinli komut ve seçeneklerle, kabuk kullanmadan (argüman dizisi) olur; istem metni dosyadan verilir.
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const ORTAK = path.join(BURASI, "..", "ortak.sh");
const KOK = process.env.ORTAK_ZEKA_KOK || path.join(os.homedir(), ".ortak-zeka");
const ISLER = path.join(KOK, "isler");
const ISTEMLER = path.join(KOK, "arayuz-istem");
const arg = (ad, v) => { const i = process.argv.indexOf(ad); return i > 0 ? process.argv[i + 1] : v; };
const PORT = Number(arg("--port", process.env.ORTAK_ARAYUZ_PORT || 4317));
const BASH = process.env.ORTAK_BASH || ["C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files\\Git\\usr\\bin\\bash.exe"].find((p) => fs.existsSync(p)) || "bash";

fs.mkdirSync(ISTEMLER, { recursive: true });
const ANAHTAR_DOSYA = path.join(KOK, "arayuz-anahtar");
let ANAHTAR = "";
try { ANAHTAR = fs.readFileSync(ANAHTAR_DOSYA, "utf8").trim(); } catch { /* ilk çalışma */ }
if (!/^[a-f0-9]{48}$/.test(ANAHTAR)) { ANAHTAR = crypto.randomBytes(24).toString("hex"); fs.writeFileSync(ANAHTAR_DOSYA, ANAHTAR, { mode: 0o600 }); }
const anahtarDogru = (a) => typeof a === "string" && a.length === ANAHTAR.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(ANAHTAR));

// ---------------- iş klasörlerini okuma ----------------
const ID_DESEN = /^\d{8}-\d{6}-[A-Za-z0-9-]{1,60}$/;
const oku = async (f, sinir = 400_000) => {
  try {
    const h = await fsp.open(f, "r");
    try { const { size } = await h.stat(); const b = Buffer.alloc(Math.min(size, sinir)); await h.read(b, 0, b.length, 0); return { metin: b.toString("utf8"), kesildi: size > sinir }; }
    finally { await h.close(); }
  } catch { return null; }
};
function bilgiCoz(t) {
  const b = {};
  const al = (re) => { const m = t.match(re); return m ? m[1] : undefined; };
  b.komut = al(/^komut=(\S+)/m);
  const tur = al(/^komut=\S+ tur=(\S+)/m); // arastir / tara / gorsel-bak içeride model komutuyla çalışır; türü göster
  if (["gemini", "claude", "codex"].includes(b.komut) && ["arastir", "tara", "gorsel-bak"].includes(tur)) b.komut = tur;
  if (/^plan-hakem:/m.test(t)) b.komut = "plan-hakem"; // plan hakemi ayrı tür: git farkına değil plana bakar
  b.model = al(/model=(\S+)/) ;
  const m2 = t.match(/^codex: hesap=(\d+) model=(\S+) efor=(\S+)/m);
  if (m2) { b.saglayici = "codex"; b.hesap = m2[1]; b.model = (t.match(/^model: (\S+)/m) || [])[1] || m2[2]; b.efor = m2[3]; }
  else if (/^agy durum=/m.test(t) || /kip=(plan|accept-edits)/.test(t)) { b.saglayici = "agy"; }
  b.klasor = al(/klasör=(.+?)\s*$/m);
  b.konusma = [...t.matchAll(/konusma=(\S+)/g)].map((m) => m[1]).filter((x) => x && x !== "").pop();
  const k = t.match(/kota: harcanan 5s %(-?[\d.]+), haftalık %(-?[\d.]+)/);
  if (k) { b.harcanan5 = Math.max(0, +k[1]); b.harcananH = Math.max(0, +k[2]); }
  const d = t.match(/^durum=(\S+) kod=(\d+) sure=(\d+)/m);
  if (d) { b.durum = d[1]; b.kod = +d[2]; b.sure = +d[3]; }
  if (b.model && b.model.startsWith("claude-")) b.saglayici = "agy";
  if (b.saglayici === "agy") b.aile = b.model && b.model.startsWith("claude-") ? "claude" : "gemini";
  else if (b.saglayici === "codex") b.aile = "codex";
  return b;
}
const zamanCoz = (id) => { const m = id.match(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0; };
const calismaIsi = new Map(); // iş klasörü adı -> arayüzde süren çalışma kimliği

const ozetOnbellek = new Map(); // iş kimliği -> özet; yalnız sonucu kesinleşmiş işler (her 15 sn'de yüzlerce dosya okunmasın)
async function isOzeti(id) {
  if (ozetOnbellek.has(id)) return ozetOnbellek.get(id);
  const d = path.join(ISLER, id);
  const [bilgi, istem, yanit, st, bst] = await Promise.all([oku(path.join(d, "bilgi.txt"), 20_000), oku(path.join(d, "istem.md"), 600), oku(path.join(d, "yanit.txt"), 300),
    fsp.stat(d).catch(() => null), fsp.stat(path.join(d, "bilgi.txt")).catch(() => null)]);
  if (!st) return null;
  const b = bilgiCoz(bilgi?.metin || "");
  const ad = id.replace(/^\d{8}-\d{6}-/, "").replace(/-\d+$/, "");
  const kesin = !!b.durum, yeniKayit = !!b.komut; // yeni kayıtta durum satırı birazdan gelebilir: önbelleğe alma
  if (!b.durum) {
    // durum satırı yok: iş sürüyor, yarıda kesildi ya da durum satırından önceki sürümün kaydı.
    // Yanıt dosyası iş bitince yazılır; yeni kayıtlarda "komut=" satırı işin başında yazılır, durum sonunda.
    const son = Math.max(st.mtimeMs, bst?.mtimeMs || 0);
    // Yeni kayıtta yanıt yazıldıktan sonra kota ölçümü 10–40 sn sürer, durum satırı ondan sonra gelir: o arada da "sürüyor".
    const yakin = Date.now() - son < (yeniKayit ? 65 : 12) * 60_000; // en uzun iş süresi 50 dk
    if ([...calismalar.values()].some((c) => c.isId === id && c.bitis == null)) b.durum = "SURUYOR";
    else if (yeniKayit) b.durum = yakin ? "SURUYOR" : "YARIM";
    else if (yanit?.metin?.trim()) b.durum = "ESKI";
    else b.durum = yakin ? "SURUYOR" : "YARIM";
  }
  if (!b.komut) b.komut = ad.replace(/-(gemini|codex|claude|ikili)$/, ""); // komut satırından önceki kayıtlar
  const ilk = (istem?.metin || "").replace(/\s*\(KURAL: Bu iş SALT OKUMA[\s\S]*$/, "").replace(/\s+/g, " ").trim();
  const o = { id, ad, zaman: zamanCoz(id), ...b, istemOzet: ilk.slice(0, 180), yanitVar: !!(yanit?.metin?.trim()) };
  if (kesin || b.durum === "ESKI") { ozetOnbellek.set(id, o); if (ozetOnbellek.size > 2000) ozetOnbellek.delete(ozetOnbellek.keys().next().value); }
  return o;
}
async function isListesi() {
  let adlar = [];
  try { adlar = (await fsp.readdir(ISLER, { withFileTypes: true })).filter((e) => e.isDirectory() && ID_DESEN.test(e.name)).map((e) => e.name); } catch { /* yok */ }
  adlar.sort().reverse();
  const l = [];
  for (const id of adlar.slice(0, 400)) { const o = await isOzeti(id); if (o) l.push(o); }
  return l;
}
async function isAyrinti(id) {
  if (!ID_DESEN.test(id)) return null;
  const d = path.join(ISLER, id);
  const o = await isOzeti(id);
  if (!o) return null;
  const dosyalar = {};
  for (const f of ["istem.md", "yanit.txt", "bilgi.txt", "dislanan.txt", "degisen.txt", "hata.txt"]) {
    const r = await oku(path.join(d, f));
    if (r) dosyalar[f] = r;
  }
  let belgeler = [];
  try { belgeler = (await fsp.readdir(d)).filter((f) => /^(belge-|gorsel-)/.test(f)); } catch { /* */ }
  return { ...o, dosyalar, belgeler, farkVar: fs.existsSync(path.join(d, "fark.diff")) };
}

// ---------------- kota (okuması yavaş: önbellek) ----------------
const KOTA_DOSYA = path.join(KOK, "arayuz-kota.json"); // son okuma: sunucu yeniden başlayınca da hemen gösterilir
let kotaOnbellek = { veri: null, zaman: 0, hata: null, bayat: true }, kotaSuruyor = null;
try { kotaOnbellek = { ...JSON.parse(fs.readFileSync(KOTA_DOSYA, "utf8")), hata: null, bayat: true }; } catch { /* ilk çalışma */ }
function kotaOku() {
  if (kotaSuruyor) return kotaSuruyor;
  kotaSuruyor = new Promise((coz) => {
    let o = "", e = "", bitti = false;
    const bitir = (hata) => {
      if (bitti) return; bitti = true; clearTimeout(t);
      try {
        if (hata) throw new Error(hata);
        const v = JSON.parse(o.slice(o.indexOf("[")));
        if (!Array.isArray(v)) throw new Error("beklenmeyen kota çıktısı");
        kotaOnbellek = { veri: v, zaman: Date.now(), hata: null, bayat: false };
        fsp.writeFile(KOTA_DOSYA, JSON.stringify({ veri: v, zaman: kotaOnbellek.zaman })).catch(() => {});
      } catch (x) {
        // hata sonrası her istekte yeni süreç açılmasın: eski veri kalır, bir dakika sonra yeniden denenir
        kotaOnbellek = { ...kotaOnbellek, hata: (hata || e || o || x.message || "kota okunamadı").slice(0, 300), bayat: false,
          zaman: kotaOnbellek.veri ? kotaOnbellek.zaman : 0, sonraDene: Date.now() + 60_000 };
      }
      kotaSuruyor = null; coz(kotaOnbellek);
    };
    const p = spawn(BASH, [ORTAK, "kota-json"], { windowsHide: true });
    const t = setTimeout(() => { agacOldur(p.pid); bitir("kota okuması 120 sn'de bitmedi"); }, 120_000);
    p.stdout.on("data", (x) => (o += x)); p.stderr.on("data", (x) => (e += x));
    p.on("error", (x) => bitir(`kota okunamadı: ${x.message}`));
    p.on("close", () => bitir());
  });
  return kotaSuruyor;
}

// ---------------- rapor ----------------
async function rapor(gun = 7) {
  const sinir = Date.now() - gun * 86400_000;
  const satir = async (f) => ((await oku(path.join(KOK, f), 5_000_000))?.metin || "").trim().split("\n").filter(Boolean).map((s) => s.split("\t"));
  const m = new Map();
  for (const s of await satir("maliyet.tsv")) {
    if (Date.parse(s[0]) < sinir) continue;
    const k = `${s[1]}|${s[4]}`;
    const r = m.get(k) || { saglayici: s[1], model: s[4], is: 0, b5: 0, h: 0, turler: {} };
    r.is++; r.b5 += Math.max(0, +s[5] || 0); r.h += Math.max(0, +s[6] || 0); r.turler[s[3]] = (r.turler[s[3]] || 0) + 1;
    m.set(k, r);
  }
  const isabet = new Map();
  for (const s of await satir("isabet.tsv")) {
    if (Date.parse(s[0]) < sinir) continue;
    const r = isabet.get(s[2]) || { model: s[2], denetim: 0, dogru: 0, yanlis: 0, emin: 0 };
    r.denetim++; r.dogru += +s[3] || 0; r.yanlis += +s[4] || 0; r.emin += +s[5] || 0;
    isabet.set(s[2], r);
  }
  return { gun, maliyet: [...m.values()].sort((a, b) => b.b5 - a.b5), isabet: [...isabet.values()] };
}

// ---------------- iş başlatma ----------------
const calismalar = new Map(); // kimlik -> { cikti: [], bitis, kod, isId, surec, dinleyiciler:Set }
const KOMUTLAR = new Set(["gemini", "claude", "codex", "arastir", "tara", "hakem", "devam", "gorsel-bak"]);
const MODELLER = /^(neon|carbon|hydrogen|sonnet|opus|guclu|normal|hafif|gorsel|gemini-4-[a-z]+(-(low|medium|high|xhigh))?|claude-(opus|sonnet)-[0-9-]+|gpt-[0-9a-z.-]+)$/;
const EFORLAR = new Set(["low", "medium", "high", "xhigh"]);
const KIMLER = new Set(["gemini", "codex", "claude", "ikili", "auto"]);
function hataVer(mesaj) { const e = new Error(mesaj); e.kullanici = true; throw e; }

async function calistir(g) {
  const komut = String(g.komut || "");
  if (!KOMUTLAR.has(komut)) hataVer("bilinmeyen komut");
  const kimlik = crypto.randomBytes(6).toString("hex");
  const a = [ORTAK, komut, "--ad", `${komut === "hakem" ? "hakem" : "ui"}-${kimlik}`];
  const metin = typeof g.metin === "string" ? g.metin : "";
  if (metin.length > 200_000) hataVer("istem çok uzun");
  let istemGerek = komut !== "hakem"; // kod hakemi istem almaz (not --odak ile gider)
  if (g.model) { if (!MODELLER.test(g.model)) hataVer("geçersiz model"); a.push("--model", g.model); }
  if (g.efor) { if (!EFORLAR.has(g.efor)) hataVer("geçersiz efor"); a.push("--efor", g.efor); }
  if (g.klasor) {
    const k = path.resolve(String(g.klasor));
    const st = await fsp.stat(k).catch(() => null);
    if (!st?.isDirectory()) hataVer("klasör yok: " + k);
    a.push("--klasor", k);
  }
  if (komut === "hakem") {
    if (g.kim) { if (!KIMLER.has(g.kim)) hataVer("geçersiz hakem"); a.push("--kim", g.kim); }
    if (g.kritik) a.push("--kritik");
    if (g.temel) { if (!/^[A-Za-z0-9._][A-Za-z0-9._~^\/-]{0,79}$/.test(g.temel)) /* "-" ile başlayamaz: git seçeneği sayılmasın */ hataVer("geçersiz temel"); a.push("--temel", g.temel); }
    if (g.odak) a.push("--odak", String(g.odak).slice(0, 2000));
    if (!g.klasor) hataVer("hakem için klasör (git deposu) gerekli");
  }
  let cwd = null;
  if (komut === "devam") {
    if (!ID_DESEN.test(String(g.devamIs || ""))) hataVer("sürdürülecek iş yok");
    const onceki = path.join(ISLER, g.devamIs);
    const bilgi = (await oku(path.join(onceki, "bilgi.txt"), 20_000))?.metin || "";
    const b = bilgiCoz(bilgi);
    if (!b.konusma) hataVer("önceki işte konuşma kimliği yok");
    // önceki işin klasöründe sürdür: yoksa model proje dosyalarını okuyamaz
    const k = b.klasor && path.resolve(b.klasor);
    const kst = k ? await fsp.stat(k).catch(() => null) : null;
    if (kst?.isDirectory()) { cwd = k; a.push("--klasor", k); }
    // plan hakemi git farkına değil plan dosyasına bakar: düz "devam" ile sürer
    const kodHakemi = !/^plan-hakem:/m.test(bilgi) && (b.komut === "hakem" || /^hakem/.test(g.devamIs.replace(/^\d{8}-\d{6}-/, "")));
    if (kodHakemi) {
      // hakem konuşması: "hakem --devam" güncel farkı yeniden çıkarır ve önceki bulgularla karşılaştırır
      if (!cwd) hataVer("hakem deposu bulunamadı");
      a[1] = "hakem"; a[3] = `hakem-${kimlik}`; istemGerek = false; // not isteğe bağlı
      a.push("--devam", onceki, "--kim", b.aile === "claude" ? "claude" : "gemini");
      if (metin.trim()) a.push("--odak", metin.slice(0, 2000));
    } else a.push("--is", onceki);
  }
  if (komut === "gorsel-bak") {
    const gorsel = path.resolve(String(g.gorsel || ""));
    if (!/\.(png|jpe?g|webp|gif)$/i.test(gorsel) || !fs.existsSync(gorsel)) hataVer("görsel dosyası bulunamadı");
    a.push("--gorsel", gorsel);
  }
  if (g.zorla === true) a.push("--zorla");
  if (g.sure) { const s = Math.round(+g.sure); if (!(s >= 60 && s <= 3000)) hataVer("süre 60–3000 sn"); a.push("--sure", String(s)); }

  // istem dosyası bütün doğrulamalardan SONRA yazılır: reddedilen istekte diskte istem kalmasın
  let istemDosya = null; // ortak.sh istemi iş klasörüne kopyalar; bu geçici dosya iş bitince silinir
  if (istemGerek) {
    if (!metin.trim()) hataVer("istem boş");
    istemDosya = path.join(ISTEMLER, `${kimlik}.md`);
    await fsp.writeFile(istemDosya, metin, { encoding: "utf8", mode: 0o600 });
    a.push("--istem", istemDosya);
  }
  const c = { kimlik, komut, baslangic: Date.now(), cikti: [], bitis: null, kod: null, isId: null, dinleyiciler: new Set(), argumanlar: a.slice(1) };
  // klasör verilmediyse boş klasörde çalışır: ortak.sh kendi klasörünü (KOK) çalışma klasörü olarak kabul etmez
  const bos = path.join(KOK, "bos");
  if (!g.klasor) await fsp.mkdir(bos, { recursive: true });
  const p = spawn(BASH, a, { windowsHide: true, cwd: cwd || (g.klasor ? path.resolve(String(g.klasor)) : bos) });
  c.surec = p;
  let boyut = 0;
  const yaz = (x) => {
    let t = x.toString("utf8");
    if (boyut > 1_000_000) return; // ortak.sh çıktısı kısadır; sınır yalnız bellek güvencesi (tam yanıt iş klasöründe)
    boyut += t.length;
    if (boyut > 1_000_000) t += "\n… (çıktı kesildi; tamamı iş klasöründe)\n";
    c.cikti.push(t);
    if (!c.isId) { const m = c.cikti.slice(-3).join("").match(/İŞ KLASÖRÜ: .*[\\/](\d{8}-\d{6}-[A-Za-z0-9-]+)/); if (m) c.isId = m[1]; }
    for (const d of c.dinleyiciler) d.write(JSON.stringify({ t }) + "\n");
  };
  p.stdout.on("data", yaz); p.stderr.on("data", yaz);
  const bitir = (kod) => { // "close" ve "error" ikisi de gelebilir: bir kez
    if (c.bitis != null) return;
    c.bitis = Date.now(); c.kod = kod;
    if (!c.isId) c.isId = isKlasoruBul(kimlik);
    for (const d of c.dinleyiciler) { d.write(JSON.stringify({ son: true, kod, isId: c.isId }) + "\n"); d.end(); }
    c.dinleyiciler.clear();
    if (istemDosya) fsp.unlink(istemDosya).catch(() => {});
    // durdurulan ya da çöken iş durum satırı yazamaz: yazılmadıysa ekle, liste onu "sürüyor" sanmasın
    const sure = Math.round((c.bitis - c.baslangic) / 1000);
    for (const id of isKlasorleri(kimlik)) {
      const f = path.join(ISLER, id, "bilgi.txt");
      fsp.readFile(f, "utf8").catch(() => "").then((t) => {
        if (/^durum=/m.test(t)) return;
        ozetOnbellek.delete(id);
        return fsp.appendFile(f, `durum=${c.durduruldu ? "DURDURULDU" : "YARIM"} kod=${kod < 0 ? 255 : kod} sure=${sure}\n`);
      }).catch(() => {});
    }
    kotaOnbellek.bayat = true; // iş kota harcadı: sonraki okuma tazelensin
  };
  p.on("close", (kod) => bitir(kod ?? -1));
  p.on("error", (e) => { yaz(Buffer.from(`HATA: ${e.message}\n`)); bitir(-1); });
  calismalar.set(kimlik, c);
  // bir günden eski, bitmiş çalışmaları unut (iş klasörleri yerinde kalır)
  for (const [k, x] of calismalar) if (x.bitis != null && Date.now() - x.bitis > 86400_000) calismalar.delete(k);
  // iş klasörü adı bilinsin diye kısa bir süre sonra ara
  // iş klasörü bilinince dinleyicilere bildir: istemci listede tek kayıt gösterir
  const isIdBildir = () => {
    if (!c.isId) c.isId = isKlasoruBul(kimlik);
    if (c.isId && c.bitis == null) for (const d of c.dinleyiciler) d.write(JSON.stringify({ isId: c.isId }) + "\n");
    return !!c.isId;
  };
  setTimeout(() => { if (c.bitis == null && !isIdBildir()) setTimeout(isIdBildir, 5000); }, 1500);
  return { kimlik };
}
function isKlasoruBul(kimlik) {
  try { return fs.readdirSync(ISLER).filter((n) => n.includes(`-${kimlik}-`) || n.includes(`-${kimlik}`)).sort().pop() || null; } catch { return null; }
}
function isKlasorleri(kimlik) { // ikili / auto hakemde birden çok alt iş klasörü olur
  try { return fs.readdirSync(ISLER).filter((n) => ID_DESEN.test(n) && n.includes(`-${kimlik}-`)); } catch { return []; }
}
// süreç ağacını kapat (bash'in başlattığı node / agy / codex dahil)
function agacOldur(pid) {
  if (!pid) return;
  if (process.platform === "win32") spawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }).on("error", () => {});
  else try { process.kill(pid, "SIGKILL"); } catch { /* */ }
}
// surec.ps1'i kodlanmış komut olarak çalıştır: "-File" yürütme ilkesine takılır (ortak.sh'deki surec_ps ile aynı yol)
function surecPs(isKlasoru) {
  return new Promise((coz) => {
    let kod;
    try { kod = Buffer.from(fs.readFileSync(path.join(BURASI, "..", "surec.ps1"), "utf8"), "utf16le").toString("base64"); } catch { return coz(false); }
    const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", kod],
      { windowsHide: true, env: { ...process.env, ORTAK_OLDUR: isKlasoru, ORTAK_ZEKA_KOK_WIN: KOK } });
    p.on("error", () => coz(false)); p.on("close", (k) => coz(k === 0));
  });
}
async function durdur(kimlik) {
  const c = calismalar.get(kimlik);
  if (!c || c.bitis != null) return false;
  c.durduruldu = true;
  agacOldur(c.surec.pid);
  // Windows'ta sert kapanışta betiğin tuzağı çalışmaz; ağaçtan kopmuş yan süreçleri iş klasörü yolundan da kapat
  const sonuc = await Promise.all(isKlasorleri(kimlik).map((id) => surecPs(path.join(ISLER, id))));
  return sonuc.every(Boolean);
}

// ---------------- HTTP ----------------
const TURLER = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml" };
const GUVENLIK = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
};
const json = (res, kod, v) => { res.writeHead(kod, { ...GUVENLIK, "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(v)); };
const govde = (req) => new Promise((coz, red) => {
  let n = 0; const p = [];
  req.on("data", (x) => { n += x.length; if (n > 300_000) { red(new Error("çok büyük")); req.destroy(); } else p.push(x); });
  req.on("end", () => { try { coz(JSON.parse(Buffer.concat(p).toString("utf8") || "{}")); } catch { red(new Error("geçersiz JSON")); } });
});
const IZINLI_HOST = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

const sunucu = http.createServer(async (req, res) => {
  try {
    if (!IZINLI_HOST.has(req.headers.host || "")) { res.writeHead(421); return res.end(); }
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) {
      const kaynak = req.headers.origin;
      if (kaynak && !IZINLI_HOST.has(kaynak.replace(/^http:\/\//, ""))) return json(res, 403, { hata: "izin yok" });
      if (!anahtarDogru(req.headers["x-ortak-anahtar"])) return json(res, 401, { hata: "anahtar gerekli" });
      const yol = url.pathname;
      if (req.method === "GET" && yol === "/api/kota") {
        if (url.searchParams.get("yenile") === "1" || !kotaOnbellek.veri || kotaOnbellek.bayat || Date.now() - kotaOnbellek.zaman > 5 * 60_000) {
          if (kotaOnbellek.sonraDene && Date.now() < kotaOnbellek.sonraDene && url.searchParams.get("yenile") !== "1") return json(res, 200, { ...kotaOnbellek, okunuyor: false, esik: 15 });
          if (url.searchParams.get("bekle") === "1" || !kotaOnbellek.veri) await kotaOku(); else kotaOku();
        }
        return json(res, 200, { ...kotaOnbellek, okunuyor: !!kotaSuruyor, esik: 15 });
      }
      if (req.method === "GET" && yol === "/api/isler") return json(res, 200, await isListesi());
      if (req.method === "GET" && yol.startsWith("/api/is/")) {
        const v = await isAyrinti(decodeURIComponent(yol.slice(8)));
        return v ? json(res, 200, v) : json(res, 404, { hata: "iş bulunamadı" });
      }
      if (req.method === "GET" && yol === "/api/rapor") return json(res, 200, await rapor(Math.min(90, Math.max(1, +url.searchParams.get("gun") || 7))));
      if (req.method === "GET" && yol === "/api/calismalar") {
        return json(res, 200, [...calismalar.values()].map((c) => ({ kimlik: c.kimlik, komut: c.komut, baslangic: c.baslangic, bitis: c.bitis, kod: c.kod, isId: c.isId })));
      }
      if (req.method === "POST" && yol === "/api/calistir") {
        try { return json(res, 200, await calistir(await govde(req))); }
        catch (e) { return json(res, 400, { hata: e.kullanici ? e.message : "istek okunamadı" }); }
      }
      const akis = yol.match(/^\/api\/calisma\/([a-f0-9]{12})\/akis$/);
      if (req.method === "GET" && akis) {
        const c = calismalar.get(akis[1]);
        if (!c) return json(res, 404, { hata: "yok" });
        res.writeHead(200, { ...GUVENLIK, "Content-Type": "application/x-ndjson; charset=utf-8" });
        res.write(JSON.stringify({ t: c.cikti.join(""), baslangic: c.baslangic, argumanlar: c.argumanlar, isId: c.isId }) + "\n");
        if (c.bitis != null) { res.write(JSON.stringify({ son: true, kod: c.kod, isId: c.isId }) + "\n"); return res.end(); }
        c.dinleyiciler.add(res); req.on("close", () => c.dinleyiciler.delete(res));
        return;
      }
      const dur = yol.match(/^\/api\/calisma\/([a-f0-9]{12})\/durdur$/);
      if (req.method === "POST" && dur) return json(res, 200, { durdu: await durdur(dur[1]) });
      return json(res, 404, { hata: "yok" });
    }
    // durağan dosyalar (yalnız arayuz/genel içinden)
    let f = url.pathname === "/" ? "/index.html" : url.pathname;
    const hedef = path.normalize(path.join(BURASI, "genel", f));
    if (!hedef.startsWith(path.join(BURASI, "genel") + path.sep) || !TURLER[path.extname(hedef)]) { res.writeHead(404, GUVENLIK); return res.end(); }
    const veri = await fsp.readFile(hedef).catch(() => null);
    if (!veri) { res.writeHead(404, GUVENLIK); return res.end(); }
    res.writeHead(200, { ...GUVENLIK, "Content-Type": TURLER[path.extname(hedef)] });
    res.end(veri);
  } catch (e) {
    try { json(res, 500, { hata: "sunucu hatası" }); } catch { /* */ }
    console.error(e);
  }
});
const adres = `http://127.0.0.1:${PORT}/#anahtar=${ANAHTAR}`;
const tarayiciAc = () => {
  if (process.platform === "win32") spawn("cmd.exe", ["/c", "start", "", adres], { windowsHide: true, detached: true }).unref();
  else spawn(process.platform === "darwin" ? "open" : "xdg-open", [adres], { detached: true, stdio: "ignore" }).unref();
};
// Sunucu zaten açıksa (ör. başlatıcıya ikinci kez basıldı) yenisini açma: yalnız tarayıcıyı aç ve çık
sunucu.on("error", (e) => {
  if (e.code !== "EADDRINUSE") throw e;
  console.log(`Ortak Zeka arayüzü zaten çalışıyor: http://127.0.0.1:${PORT}/`);
  if (process.argv.includes("--ac")) tarayiciAc();
  setTimeout(() => process.exit(0), 500);
});
sunucu.listen(PORT, "127.0.0.1", () => {
  console.log(`Ortak Zeka arayüzü: ${adres}`);
  console.log("Bu pencere açık kaldıkça arayüz çalışır; kapatınca durur.");
  if (process.argv.includes("--ac")) tarayiciAc();
});
