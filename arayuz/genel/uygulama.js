// Ortak Zeka — Sevk Masası (arayüz). Dış modellerin yanıtları güvenilmez veridir: hiçbir yerde innerHTML kullanılmaz,
// her şey textContent / DOM düğümüyle çizilir.
const $ = (s, k = document) => k.querySelector(s);
const el = (ad, ozellik = {}, ...cocuk) => {
  const e = document.createElement(ad);
  for (const [k, v] of Object.entries(ozellik)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "style") e.style.cssText = v; // CSSOM: CSP'nin style-src 'self' kuralına takılmaz
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of cocuk.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
};

// ---------------- anahtar ve API ----------------
const ESIK = 15;
let anahtar = "";
{
  const m = location.hash.match(/anahtar=([a-f0-9]{48})/);
  if (m) {
    // "#anahtar=…" ya da "#/is/<kimlik>&anahtar=…": anahtar saklanır ve adresten silinir, sayfa yolu kalır
    localStorage.setItem("ortak-anahtar", m[1]);
    const kalan = location.hash.replace(/[#&]?anahtar=[a-f0-9]{48}/, "").replace(/^#?/, "");
    history.replaceState(null, "", location.pathname + "#" + (kalan.startsWith("/") ? kalan : "/"));
  }
  anahtar = localStorage.getItem("ortak-anahtar") || "";
}
async function api(yol, secenek = {}) {
  const r = await fetch(yol, { ...secenek, headers: { "X-Ortak-Anahtar": anahtar, "Content-Type": "application/json", ...(secenek.headers || {}) } });
  if (r.status === 401) { anahtarYok(); throw new Error("anahtar"); }
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(v.hata || `HTTP ${r.status}`);
  return v;
}
function anahtarYok() {
  localStorage.removeItem("ortak-anahtar");
  document.body.replaceChildren($("#sablon-anahtar").content.cloneNode(true));
}

// ---------------- biçimleme ----------------
const iki = (n) => String(n).padStart(2, "0");
function saatYaz(ms, uzun = false) {
  if (!ms) return "—";
  const d = new Date(ms), b = new Date();
  const hm = `${iki(d.getHours())}:${iki(d.getMinutes())}`;
  if (d.toDateString() === b.toDateString()) return hm;
  const dun = new Date(b); dun.setDate(b.getDate() - 1);
  if (d.toDateString() === dun.toDateString()) return uzun ? `Dün ${hm}` : "Dün";
  return uzun ? `${iki(d.getDate())}.${iki(d.getMonth() + 1)} ${hm}` : `${iki(d.getDate())}.${iki(d.getMonth() + 1)}`;
}
function sureYaz(sn) {
  if (sn == null) return "";
  if (sn < 60) return `${sn} sn`;
  const dk = Math.floor(sn / 60), s = sn % 60;
  return dk < 60 ? `${dk} dk ${iki(s)} sn` : `${Math.floor(dk / 60)} sa ${iki(dk % 60)} dk`;
}
function kalanYaz(ms) {
  if (!ms) return "?";
  let d = Math.round((ms - Date.now()) / 60000);
  if (d <= 0) return "şimdi";
  const g = Math.floor(d / 1440); d -= g * 1440;
  const s = Math.floor(d / 60), dk = d % 60;
  if (g) return `${g} g ${s} sa`;
  return s ? `${s} sa ${iki(dk)} dk` : `${dk} dk`;
}
const GUNLER = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
const sifirYaz = (ms) => { if (!ms) return "?"; const d = new Date(ms); return `${GUNLER[d.getDay()]} ${iki(d.getHours())}:${iki(d.getMinutes())}`; };
const yuzde = (x) => (x == null ? "—" : `%${Math.round(x)}`);
const MODEL_AD = {
  "gemini-4-neon": "Gemini Neon", "gemini-4-carbon": "Gemini Carbon", "gemini-4-hydrogen": "Gemini Hydrogen",
  "claude-sonnet-5-5": "Claude Sonnet", "claude-opus-5-5": "Claude Opus",
};
const EFOR_AD = { low: "düşük", medium: "orta", high: "yüksek", xhigh: "en yüksek" };
const CODEX_TAKMA = { guclu: "ChatGPT güçlü", normal: "ChatGPT normal", hafif: "ChatGPT hafif", gorsel: "ChatGPT görsel", oto: "ChatGPT otomatik" };
function modelAd(m) {
  if (!m) return "—";
  const tk = m.match(/^(guclu|normal|hafif|gorsel|oto):(\w+)$/); // maliyet.tsv Codex'i takma adıyla yazar
  if (tk) return `${CODEX_TAKMA[tk[1]]} · ${EFOR_AD[tk[2]] || tk[2]}`;
  const ef = m.match(/-(low|medium|high|xhigh)$/);
  const kok = ef ? m.slice(0, -ef[0].length) : m;
  const ad = MODEL_AD[kok] || kok.replace(/^gpt-/, "GPT ");
  return ef ? `${ad} · ${EFOR_AD[ef[1]]}` : ad;
}
const TUR_AD = { hakem: "Hakem", "plan-hakem": "Plan hakemi", "hakem-devam": "Hakem 2. tur", "plan-hakem-devam": "Plan 2. tur", arastir: "Araştırma", tara: "Tarama", "gorsel-bak": "Görsel", gemini: "Serbest", claude: "Serbest", codex: "Serbest", devam: "Sürdürme" };
const turAd = (t) => TUR_AD[t] || t || "İş";
const DURUM_AD = { TAMAM: "Tamam", SURUYOR: "Sürüyor", ESKI: "Bitti", YARIM: "Yarım", BOS: "Boş yanıt", SUPHELI: "Şüpheli", IZIN_RED: "İzin yok", ZAMAN_ASIMI: "Zaman aşımı", KOTA_SINIRI: "Kota sınırı", LIMIT: "Limit", MESGUL: "Meşgul", MODEL_YOK: "Model yok", SANDBOX: "Kum havuzu", DEGISTI: "Dosya değişti", AGY_YOK: "Antigravity yok", DURDURULDU: "Durduruldu" };
const durumAd = (d) => DURUM_AD[d] || d || "—";
const durumSinif = (d) => (["TAMAM", "SURUYOR", "ESKI", "YARIM"].includes(d) ? `d-${d}` : "d-hata");

// ---------------- güvenli markdown -> DOM ----------------
function satirIci(metin) {
  const f = document.createDocumentFragment();
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
  let i = 0, m;
  while ((m = re.exec(metin))) {
    if (m.index > i) f.append(metin.slice(i, m.index));
    if (m[1]) f.append(el("code", { text: m[1].slice(1, -1) }));
    else if (m[2]) f.append(el("strong", { text: m[2].slice(2, -2) }));
    else if (m[3]) f.append(el("a", { href: m[4], target: "_blank", rel: "noopener noreferrer", text: m[3] }));
    else if (m[5]) f.append(el("a", { href: m[5], target: "_blank", rel: "noopener noreferrer", text: m[5] }));
    i = re.lastIndex;
  }
  if (i < metin.length) f.append(metin.slice(i));
  return f;
}
function markdown(metin) {
  const kok = document.createDocumentFragment();
  const satirlar = metin.replace(/\r/g, "").split("\n");
  let p = null, liste = null;
  const bitir = () => { p = null; liste = null; };
  for (let i = 0; i < satirlar.length; i++) {
    const s = satirlar[i];
    const cit = s.match(/^\s*```(\S*)/);
    if (cit) {
      bitir();
      const kod = [];
      for (i++; i < satirlar.length && !/^\s*```/.test(satirlar[i]); i++) kod.push(satirlar[i]);
      kok.append(el("pre", {}, el("code", { text: kod.join("\n") })));
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(s) && /^\s*\|[\s:|-]+\|\s*$/.test(satirlar[i + 1] || "")) {
      bitir();
      const hucre = (x) => x.trim().replace(/^\||\|$/g, "").split("|").map((h) => h.trim());
      const t = el("table"), bas = el("tr");
      for (const h of hucre(s)) bas.append(el("th", {}, satirIci(h)));
      t.append(el("thead", {}, bas));
      const gv = el("tbody");
      for (i += 2; i < satirlar.length && /^\s*\|.*\|\s*$/.test(satirlar[i]); i++) {
        const tr = el("tr"); for (const h of hucre(satirlar[i])) tr.append(el("td", {}, satirIci(h))); gv.append(tr);
      }
      i--; t.append(gv); kok.append(t);
      continue;
    }
    const bas = s.match(/^(#{1,4})\s+(.*)/);
    if (bas) { bitir(); kok.append(el(`h${Math.min(4, bas[1].length + 1)}`, {}, satirIci(bas[2]))); continue; }
    const mad = s.match(/^\s*(?:[-*+]|(\d+)[.)])\s+(.*)/);
    if (mad) {
      const tur = mad[1] ? "ol" : "ul";
      if (!liste || liste.tagName.toLowerCase() !== tur) { p = null; liste = el(tur); kok.append(liste); }
      liste.append(el("li", {}, satirIci(mad[2])));
      continue;
    }
    if (!s.trim()) { bitir(); continue; }
    if (liste && /^\s{2,}\S/.test(s)) { liste.lastChild.append(document.createTextNode(" "), satirIci(s.trim())); continue; }
    liste = null;
    const bulgu = /^(B|P)\d+\s+\[/.test(s);
    if (!p || bulgu) { p = el("p", { class: bulgu ? "bulgu" : null }); kok.append(p); }
    else p.append(el("br"));
    p.append(satirIci(s));
  }
  return kok;
}

// ---------------- durum ----------------
const D = {
  isler: [], kota: null, kotaOkunuyor: false, rapor: null, raporGun: 7,
  gorunum: localStorage.getItem("ortak-gorunum") || "sohbet",
  suzgec: { tur: "", aile: "", durum: "", ara: "" },
  ayrinti: new Map(), // iş kimliği -> ayrıntı
  calismalar: new Map(), // kimlik -> { kimlik, komut, metin, baslangic, cikti, bitis, kod, isId, konu }
  sevkSekme: null, taslak: {},
};
const aileOf = (is) => is.aile || "bilinmiyor";
const konuAnahtari = (is) => (is.konusma && is.saglayici === "agy" ? `k:${is.konusma}` : `i:${is.id}`);

function konular() {
  const m = new Map();
  for (const is of D.isler) {
    const k = konuAnahtari(is);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(is);
  }
  return [...m.entries()].map(([k, l]) => { l.sort((a, b) => a.zaman - b.zaman); return { anahtar: k, turlar: l, son: l[l.length - 1], ilk: l[0] }; })
    .sort((a, b) => b.son.zaman - a.son.zaman);
}
function suzgectenGecer(is) {
  const s = D.suzgec;
  if (s.tur && !(is.komut === s.tur || (s.tur === "hakem" && /hakem/.test(is.komut || "")) || (s.tur === "serbest" && ["gemini", "claude", "codex", "devam"].includes(is.komut)))) return false;
  if (s.aile && aileOf(is) !== s.aile) return false;
  if (s.durum === "hata" && ["TAMAM", "SURUYOR", "ESKI"].includes(is.durum)) return false;
  if (s.durum && s.durum !== "hata" && is.durum !== s.durum) return false;
  if (s.ara) { const a = s.ara.toLocaleLowerCase("tr"); if (!`${is.istemOzet} ${is.ad} ${is.model}`.toLocaleLowerCase("tr").includes(a)) return false; }
  return true;
}

// ---------------- kota cetveli ----------------
function kotaCiz() {
  const t = $("#kota-tablo");
  const not = $("#kota-not");
  const k = D.kota;
  if (!k?.veri) { not.textContent = k?.hata ? `okunamadı: ${k.hata}` : "okunuyor… (ilk okuma 20–40 sn sürebilir)"; t.replaceChildren(); return; }
  const yas = Math.round((Date.now() - k.zaman) / 60000);
  not.textContent = `${k.okunuyor || D.kotaOkunuyor ? "tazeleniyor… · " : ""}${!k.zaman ? "" : yas < 1 ? "az önce okundu" : yas < 120 ? `${yas} dk önce okundu` : `${saatYaz(k.zaman, true)} okundu`} · kırmızı çentik %${ESIK} sınırı: hiçbir iş kotayı bunun altına indirmez`;
  const hucreler = [
    el("div", { class: "kb bas hesap-sutun", role: "columnheader" }, el("span", { class: "etiket", text: "Hesap" })),
    el("div", { class: "kb bas", role: "columnheader" }, el("span", { class: "etiket", text: "5 saatlik — kalan · yenilenme" })),
    el("div", { class: "kb bas", role: "columnheader" }, el("span", { class: "etiket", text: "Haftalık — kalan · yenilenme" })),
    el("div", { class: "kb bas durum-sutun", role: "columnheader" }, el("span", { class: "etiket", text: "Durum" })),
  ];
  for (const h of k.veri) {
    const aile = h.saglayici === "codex" ? "codex" : h.id;
    const enaz = h.hata ? null : Math.min(h.b5 ?? 100, h.h ?? 100);
    const durum = h.hata ? ["bilinmiyor", h.hata] : enaz <= ESIK ? ["kilitli", "Sınırda"] : enaz <= ESIK + 10 ? ["yakin", "Yaklaşıyor"] : ["uygun", "Uygun"];
    const ad = h.saglayici === "codex" ? `ChatGPT · hesap ${h.id}` : h.id === "gemini" ? "Antigravity · Gemini" : "Antigravity · Claude";
    const alt = h.saglayici === "codex" && h.sifirlama_hakki != null ? `sıfırlama ${h.sifirlama_hakki}` : "";
    const satirSinif = durum[0] === "kilitli" ? " soluk-satir" : "";
    hucreler.push(
      el("div", { class: `kb hesap-sutun${satirSinif}`, role: "cell" }, el("div", { class: "hesap" },
        el("span", { class: `hesap-isaret s-${aile}` }), el("span", { class: "hesap-ad", text: ad }), alt ? el("span", { class: "hesap-alt", text: alt }) : null)),
      el("div", { class: `kb${satirSinif}`, role: "cell" }, pencere(h.b5, h.b5_sifir, "5s")),
      el("div", { class: `kb${satirSinif}`, role: "cell" }, pencere(h.h, h.h_sifir, "hafta")),
      el("div", { class: "kb durum-sutun", role: "cell" }, el("span", { class: `damga ${durum[0]}`, title: durum[1], text: durum[0] === "bilinmiyor" ? "Okunamadı" : durum[1] })),
    );
  }
  t.replaceChildren(...hucreler);
}
function pencere(deger, sifir, tur) {
  // tek satır: ray | kalan | yenilenme. "Sınıra kaç puan" çentikten okunur, ayrıntısı ipucunda.
  const yenilenme = !sifir ? "bilinmiyor" : tur === "5s" ? `${kalanYaz(sifir)} sonra` : sifirYaz(sifir);
  if (deger == null) return el("div", { class: "pencere" }, el("div", { class: "ray" }), el("span", { class: "pencere-deger", text: "—" }), el("span", { class: "pencere-alt", text: "veri yok" }));
  const sinif = deger <= ESIK ? "sinirda" : deger <= ESIK + 10 ? "yakin" : "";
  const ad = tur === "5s" ? "5 saatlik" : "Haftalık";
  const ray = el("div", { class: "ray", style: `--esik:${ESIK}%;--deger:${Math.max(0, Math.min(100, deger))}%`, role: "meter", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(deger)), "aria-label": `${ad} kalan` },
    el("span", { class: `dolu ${sinif}` }), el("span", { class: "rezerv" }), el("span", { class: "centik" }));
  const pay = Math.round(deger - ESIK);
  const ipucu = `${ad}: kalan ${yuzde(deger)} · ${pay > 0 ? `%${ESIK} sınırına ${pay} puan` : "sınırda"} · yenilenme ${!sifir ? "bilinmiyor" : `${sifirYaz(sifir)} (${kalanYaz(sifir)} sonra)`}`;
  return el("div", { class: "pencere", title: ipucu }, ray, el("span", { class: "pencere-deger", text: yuzde(deger) }), el("span", { class: "pencere-alt", text: yenilenme }));
}
async function kotaYukle(yenile = false) {
  try {
    if (yenile) { D.kotaOkunuyor = true; kotaCiz(); }
    D.kota = await api(`/api/kota${yenile ? "?yenile=1&bekle=1" : ""}`);
  } catch { /* gösterilir */ } finally { D.kotaOkunuyor = false; kotaCiz(); sevkKotaGuncelle(); }
  if (D.kota?.okunuyor) setTimeout(() => kotaYukle(), 8000);
}
function kalanKota(aile) {
  const v = D.kota?.veri; if (!v) return null;
  const l = v.filter((h) => !h.hata && (aile === "codex" ? h.saglayici === "codex" : h.id === aile));
  if (!l.length) return null;
  return Math.max(...l.map((h) => Math.min(h.b5 ?? 0, h.h ?? 0)));
}

// ---------------- iş listesi ----------------
async function islerYukle() {
  try { D.isler = await api("/api/isler"); } catch { return; }
  for (const c of D.calismalar.values()) if (c.isId && c.bitis) D.ayrinti.delete(c.isId);
  const y = yol();
  if (y.ad === "masa" || y.ad === "is") listeCiz();
  // açık konuşmada bir turun durumu değiştiyse (ör. terminalden başlatılan iş bitti) yeniden çiz
  if (y.ad === "is" && y.is && D.acikImza) {
    const k = konular().find((x) => x.turlar.some((t) => t.id === y.is));
    if (k && konuImza(k) !== D.acikImza) { for (const t of k.turlar) D.ayrinti.delete(t.id); belgeCiz(y); }
  }
}
const konuImza = (k) => k.turlar.map((t) => `${t.id}:${t.durum}`).join("|");
function listeCiz() {
  const kap = $("#kayitlar"); if (!kap) return;
  const secili = yol().is;
  const ogeler = [];
  // arayüzden başlatılıp henüz klasörü listede olmayan çalışmalar en üstte
  for (const c of [...D.calismalar.values()].reverse()) {
    if (c.isId && D.isler.some((i) => i.id === c.isId)) continue; // iş klasörü listede: tek kayıt
    if (c.konu) continue;
    ogeler.push(el("li", {}, el("a", { class: "kayit", href: `#/calisma/${c.kimlik}`, "aria-current": yol().calisma === c.kimlik ? "true" : null },
      el("span", { class: "kayit-saat", text: saatYaz(c.baslangic) }),
      el("span", { class: "kayit-ust" }, el("span", { class: "kayit-tur", text: turAd(c.komut) }), el("span", { class: "kayit-model", text: c.etiket || "" })),
      el("span", { class: `kayit-durum ${c.bitis ? (c.kod === 0 ? "d-TAMAM" : "d-hata") : "d-SURUYOR"}`, text: c.bitis ? (c.kod === 0 ? "Bitti" : `Çıkış ${c.kod}`) : "Sürüyor" }),
      el("span", { class: "kayit-ozet", text: c.metin.slice(0, 160) || "(hakem)" }))));
  }
  if (D.gorunum === "sohbet") {
    for (const k of konular()) {
      if (!k.turlar.some(suzgectenGecer)) continue;
      const s = k.son, i = k.ilk;
      const maliyet = k.turlar.reduce((t, x) => t + (x.harcanan5 || 0), 0);
      ogeler.push(el("li", {}, el("a", {
        class: "kayit", href: `#/is/${encodeURIComponent(i.id)}`, "aria-current": k.turlar.some((x) => x.id === secili) ? "true" : null,
        style: `border-left-color:${k.turlar.some((x) => x.id === secili) ? "" : "transparent"}`,
      },
        el("span", { class: "kayit-saat", text: saatYaz(s.zaman) }),
        el("span", { class: "kayit-ust" },
          el("span", { class: `kayit-tur c-${aileOf(i)}`, text: turAd(i.komut === "hakem" ? i.ad.replace(/-[0-9a-f]{12}$/, "").replace(/^hakem-(gemini|codex|claude)$/, "hakem") : i.komut) }),
          el("span", { class: "kayit-model", text: `${modelAd(i.model)}${k.turlar.length > 1 ? ` · ${k.turlar.length} tur` : ""}` })),
        el("span", { class: "kayit-maliyet" }, el("span", { class: `kayit-durum ${durumSinif(s.durum)}`, text: durumAd(s.durum) }), maliyet ? ` −${maliyet.toFixed(1)}` : ""),
        el("span", { class: "kayit-ozet", text: baslikYap(i) }))));
    }
  } else {
    for (const is of D.isler.filter(suzgectenGecer)) {
      ogeler.push(el("li", {}, el("a", { class: "kayit", href: `#/is/${encodeURIComponent(is.id)}`, "aria-current": is.id === secili ? "true" : null },
        el("span", { class: "kayit-saat", text: saatYaz(is.zaman) }),
        el("span", { class: "kayit-ust" }, el("span", { class: `kayit-tur c-${aileOf(is)}`, text: turAd(is.komut) }), el("span", { class: "kayit-model", text: modelAd(is.model) })),
        el("span", { class: "kayit-maliyet" }, el("span", { class: `kayit-durum ${durumSinif(is.durum)}`, text: durumAd(is.durum) }), is.harcanan5 ? ` −${is.harcanan5.toFixed(1)}` : ""),
        el("span", { class: "kayit-ozet", text: baslikYap(is) }))));
    }
  }
  if (!ogeler.length) ogeler.push(el("li", { class: "liste-bos", text: D.isler.length ? "Süzgece uyan iş yok." : "Henüz iş yok. Sağdaki formdan ilk sevki yap." }));
  kap.replaceChildren(...ogeler);
}

// ---------------- yönlendirme ----------------
function yol() {
  const h = location.hash.replace(/^#/, "") || "/";
  let m;
  if ((m = h.match(/^\/is\/(.+)$/))) return { ad: "is", is: decodeURIComponent(m[1]) };
  if ((m = h.match(/^\/calisma\/([a-f0-9]{12})$/))) return { ad: "is", calisma: m[1] };
  if (h === "/raporlar") return { ad: "raporlar" };
  if (h === "/yeni") return { ad: "masa", yeni: true };
  return { ad: "masa" };
}
function ciz() {
  const y = yol();
  for (const a of document.querySelectorAll(".sekmeler a")) a.toggleAttribute("aria-current", a.dataset.bolum === (y.ad === "raporlar" ? "raporlar" : "masa")) && a.setAttribute("aria-current", "page");
  if (y.ad === "raporlar") return raporCiz();
  masaCiz(y);
}

// ---------------- masa ----------------
function masaCiz(y) {
  const ana = $("#ana");
  let masa = $(".masa", ana);
  if (!masa) {
    const sec = (ad, secenekler) => {
      const s = el("select", { "aria-label": ad, onchange: (e) => { D.suzgec[ad] = e.target.value; listeCiz(); } });
      for (const [v, t] of secenekler) s.append(el("option", { value: v, text: t }));
      s.value = D.suzgec[ad];
      return s;
    };
    const gorunumDugme = (ad, metin) => el("button", { type: "button", "aria-pressed": String(D.gorunum === ad), onclick: (e) => {
      D.gorunum = ad; localStorage.setItem("ortak-gorunum", ad);
      for (const b of e.target.parentNode.children) b.setAttribute("aria-pressed", String(b === e.target));
      listeCiz();
    }, text: metin });
    masa = el("div", { class: "masa" },
      el("aside", { class: "liste", "aria-label": "İşler" },
        el("div", { class: "liste-bas" },
          el("div", { class: "liste-bas-satir" },
            el("h2", { class: "etiket" }, el("span", { class: "no", text: "02" }), "Kayıt defteri"),
            el("div", { class: "anahtar-sec", role: "group", "aria-label": "Görünüm" }, gorunumDugme("sohbet", "Konuşmalar"), gorunumDugme("tum", "Tüm işler"))),
          el("div", { class: "suzgecler" },
            sec("tur", [["", "Her tür"], ["serbest", "Serbest"], ["hakem", "Hakem"], ["arastir", "Araştırma"], ["tara", "Tarama"], ["gorsel-bak", "Görsel"]]),
            sec("aile", [["", "Her model"], ["gemini", "Gemini"], ["claude", "Claude"], ["codex", "ChatGPT"]]),
            sec("durum", [["", "Her durum"], ["TAMAM", "Tamam"], ["SURUYOR", "Sürüyor"], ["hata", "Sorunlu"]])),
          el("input", { class: "ara", type: "search", placeholder: "İstemde ara…", "aria-label": "İstemde ara", value: D.suzgec.ara, oninput: (e) => { D.suzgec.ara = e.target.value; listeCiz(); } })),
        el("ul", { class: "kayitlar", id: "kayitlar" })),
      el("section", { class: "belge", id: "belge", "aria-live": "polite" }));
    ana.replaceChildren(masa);
  }
  masa.classList.toggle("belge-acik", y.ad === "is" || !!y.yeni);
  listeCiz();
  // kota cetveli sonradan yüklenip listeyi aşağı itebilir: bir kez de az sonra kaydır
  const kaydir = () => $(".kayit[aria-current=\"true\"]")?.scrollIntoView({ block: "center" });
  kaydir(); setTimeout(kaydir, 400);
  belgeCiz(y);
}

async function belgeCiz(y) {
  const belge = $("#belge");
  if (y.calisma) return calismaBelgesi(belge, y.calisma);
  if (y.ad === "is") {
    const is = D.isler.find((i) => i.id === y.is);
    if (!is) {
      belge.replaceChildren(el("div", { class: "bos-belge" }, el("h2", { text: "İş bulunamadı" }), el("p", { text: "Kayıt silinmiş ya da liste henüz yüklenmedi." })));
      return;
    }
    const k = konular().find((x) => x.turlar.some((t) => t.id === is.id));
    return konuBelgesi(belge, k);
  }
  // yeni sevk / boş masa
  const akis = el("div", { class: "belge-akis" },
    el("div", { class: "kunye" }, el("h1", { text: "Yeni sevk" }),
      el("div", { class: "kunye-meta" }, el("span", { text: "Bir model seç, işi yaz, gönder. Yanıt bu sayfada belirir; Antigravity konuşmaları aynı konuşmada sürdürülebilir." }))),
    el("div", { class: "bos-belge" },
      el("h2", { text: "Ne zaman hangisi?" }),
      el("ol", {},
        el("li", { text: "Kod değişikliğinden sonra: Hakem → Gemini (normal) ya da İkili + kritik (ödeme, güvenlik)." }),
        el("li", { text: "Web’den bilgi: Araştırma (Gemini Hydrogen; ucuz ve hızlı)." }),
        el("li", { text: "Bir klasörün özeti, log okuma: Tarama." }),
        el("li", { text: "Ekran görüntüsü yorumu: Görsel (ChatGPT görsel modeli)." }),
        el("li", { text: "Gerisi: Serbest. Derin düşünme gerekirse Gemini Carbon; Opus pahalıdır." }))));
  belge.replaceChildren(akis, sevkFormu(null));
  if (y.yeni) $("#sevk-metin")?.focus();
}

async function ayrintiAl(id) {
  if (D.ayrinti.has(id)) return D.ayrinti.get(id);
  const v = await api(`/api/is/${encodeURIComponent(id)}`);
  if (v.durum !== "SURUYOR") D.ayrinti.set(id, v);
  return v;
}

const klasorAdi = (k) => (k || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
function baslikYap(is) {
  // hakem/tarama istemleri hep aynı kalıpla başlar; başlık olarak işin türü ve klasörü daha çok şey söyler
  if (/hakem/.test(is.komut || "") && is.klasor) return `${turAd(is.komut)} · ${klasorAdi(is.klasor)}`;
  if (is.komut === "tara" && is.klasor) return `Tarama · ${klasorAdi(is.klasor)}`;
  return (is.istemOzet || is.ad).replace(/^#+\s*/, "").slice(0, 110);
}

async function konuBelgesi(belge, k) {
  const ilk = k.ilk, son = k.son;
  D.acikImza = konuImza(k); // islerYukle bununla karşılaştırıp durum değişince yeniden çizer
  const maliyet5 = k.turlar.reduce((t, x) => t + (x.harcanan5 || 0), 0);
  const maliyetH = k.turlar.reduce((t, x) => t + (x.harcananH || 0), 0);
  const sure = k.turlar.some((x) => x.sure != null) ? k.turlar.reduce((t, x) => t + (x.sure || 0), 0) : null;
  const baslik = baslikYap(ilk);
  const akis = el("div", { class: "belge-akis", id: "akis" },
    el("div", { class: "kunye" },
      el("div", {}, el("a", { class: "dugme-ince geri", href: "#/", text: "← Liste" }), el("h1", { text: baslik })),
      el("div", { class: "kunye-eylem" },
        el("button", { class: "dugme-ince", type: "button", text: "Klasör yolunu kopyala", onclick: () => navigator.clipboard?.writeText(`%USERPROFILE%\\.ortak-zeka\\isler\\${son.id}`) })),
      el("div", { class: "kunye-meta" },
        el("span", {}, "Model ", el("b", { text: modelAd(son.model) })),
        son.hesap ? el("span", {}, "Hesap ", el("b", { text: `ChatGPT ${son.hesap}` })) : null,
        el("span", {}, "Tur ", el("b", { text: String(k.turlar.length) })),
        el("span", {}, "Süre ", el("b", { text: sureYaz(sure) || "—" })),
        el("span", {}, "Kota ", el("b", { text: `5s −${maliyet5.toFixed(1)} · hafta −${maliyetH.toFixed(1)}` })),
        ilk.konusma ? el("span", { class: "mono", title: ilk.konusma, text: `konuşma ${ilk.konusma.slice(0, 8)}` }) : null)));
  belge.replaceChildren(akis, sevkFormu(k));
  let no = 0;
  for (const t of k.turlar) {
    no++;
    const yer = el("article", { class: "tur", id: `tur-${t.id}` }, el("p", { class: "not", text: "yükleniyor…" }));
    akis.append(yer);
    turCiz(yer, t, no);
  }
  for (const c of D.calismalar.values()) if (c.konu === k.anahtar && !(c.isId && k.turlar.some((t) => t.id === c.isId))) akis.append(calismaTuru(c, ++no));
  const hedef = document.getElementById(`tur-${yol().is}`);
  if (hedef && k.turlar.length > 1 && yol().is !== ilk.id) hedef.scrollIntoView({ block: "start" });
}

async function turCiz(yer, t, no) {
  let a;
  try { a = await ayrintiAl(t.id); } catch (e) { yer.replaceChildren(el("p", { class: "uyari", text: `Okunamadı: ${e.message}` })); return; }
  const istem = (a.dosyalar["istem.md"]?.metin || "").replace(/\s*\(KURAL: Bu iş SALT OKUMA[\s\S]*?\)\s*$/, ""); // ortak.sh'nin eklediği kural
  const yanit = a.dosyalar["yanit.txt"]?.metin || "";
  const istemKutu = el("div", { class: "istem", text: istem.trim() || "(istem yok)" });
  const parcalar = [
    el("div", { class: "tur-bas" },
      el("span", { class: "tur-no", text: `#${iki(no)}` }),
      el("span", { class: "etiket" }, `${turAd(t.komut)} · `, el("span", { lang: "en", text: modelAd(t.model) }), t.hesap ? ` · hesap ${t.hesap}` : ""), // model adları İngilizce büyük harfe çevrilsin (GEMİNİ değil)
      el("span", { class: "tur-meta" },
        el("span", { text: saatYaz(t.zaman, true) }),
        t.sure != null ? el("span", { text: sureYaz(t.sure) }) : null,
        t.harcanan5 != null ? el("span", { title: "harcanan kota (5 saatlik / haftalık)", text: `−${t.harcanan5.toFixed(1)} / −${(t.harcananH || 0).toFixed(1)}` }) : null,
        el("span", { class: `kayit-durum ${durumSinif(t.durum)}`, text: durumAd(t.durum) }))),
    istemKutu,
  ];
  if (istem.length > 900) parcalar.push(el("button", { class: "dugme-ince", type: "button", style: "margin:-6px 0 14px", text: "İstemin tamamı", onclick: (e) => { istemKutu.classList.toggle("acik"); e.target.textContent = istemKutu.classList.contains("acik") ? "Kısalt" : "İstemin tamamı"; } }));
  if (t.durum !== "TAMAM" && t.durum !== "ESKI" && t.durum !== "SURUYOR") {
    parcalar.push(el("p", { class: "uyari", text: `${durumAd(t.durum)}: bu yanıta güvenme.${t.durum === "KOTA_SINIRI" ? " Kullanım limitiniz %15'e geldi; sıfırlanmayı bekle." : ""}` }));
  }
  if (yanit.trim()) {
    const y = el("div", { class: "yanit" }); y.append(markdown(yanit)); parcalar.push(y);
    if (a.dosyalar["yanit.txt"].kesildi) parcalar.push(el("p", { class: "not", text: "Yanıt çok uzun; ilk 400 KB gösteriliyor." }));
  } else if (t.durum === "SURUYOR") {
    parcalar.push(el("p", { class: "not", text: "İş sürüyor; bitince yanıt burada görünecek." }));
  } else {
    const h = (a.dosyalar["hata.txt"]?.metin || "").trim().split("\n").slice(-6).join("\n");
    parcalar.push(el("div", { class: "canli bitti", text: h || "Yanıt yok." }));
  }
  if (a.dosyalar["dislanan.txt"]?.metin?.trim()) parcalar.push(el("details", {}, el("summary", { class: "not", text: "Gizlilik nedeniyle farka konmayan dosyalar" }), el("pre", { class: "canli bitti", text: a.dosyalar["dislanan.txt"].metin })));
  parcalar.push(el("details", {}, el("summary", { class: "not", text: "Ham kayıt (bilgi.txt)" }), el("pre", { class: "canli bitti", text: a.dosyalar["bilgi.txt"]?.metin || "" })));
  yer.replaceChildren(...parcalar);
}

// ---------------- canlı çalışma ----------------
function calismaTuru(c, no) {
  const cikti = el("div", { class: `canli${c.bitis ? " bitti" : ""}`, text: c.cikti || "başlatılıyor…" });
  const sayac = el("span", { class: "sayac" });
  const art = el("article", { class: "tur", "data-calisma": c.kimlik },
    el("div", { class: "tur-bas" }, el("span", { class: "tur-no", text: `#${iki(no)}` }), el("span", { class: "etiket" }, `${turAd(c.komut)} · `, el("span", { lang: "en", text: c.etiket || "" })),
      el("span", { class: "tur-meta" }, sayac,
        c.bitis ? null : el("button", { class: "dugme-ince dugme-tehlike", type: "button", text: "Durdur", onclick: () => api(`/api/calisma/${c.kimlik}/durdur`, { method: "POST" }) }))),
    c.metin ? el("div", { class: "istem", text: c.metin }) : null, cikti);
  let baglandi = false; // ilk tikte henüz sayfaya eklenmemiş olabilir; sayfadan çıkınca durur
  const tik = () => {
    sayac.textContent = sureYaz(Math.round(((c.bitis || Date.now()) - c.baslangic) / 1000));
    if (art.isConnected) baglandi = true;
    if (!c.bitis && (!baglandi || art.isConnected)) setTimeout(tik, 1000);
  };
  tik();
  c.goruntuler = c.goruntuler || new Set();
  c.goruntuler.add({ cikti, art });
  return art;
}
function calismaBelgesi(belge, kimlik) {
  const c = D.calismalar.get(kimlik);
  if (!c) { belge.replaceChildren(el("div", { class: "bos-belge" }, el("h2", { text: "Çalışma bulunamadı" }), el("p", { text: "Sunucu yeniden başlamış olabilir; iş listede görünür." }))); return; }
  if (c.bitis && c.isId && D.isler.some((i) => i.id === c.isId)) { location.hash = `#/is/${encodeURIComponent(c.isId)}`; return; }
  const akis = el("div", { class: "belge-akis" },
    el("div", { class: "kunye" }, el("div", {}, el("a", { class: "dugme-ince geri", href: "#/", text: "← Liste" }), el("h1", { text: c.metin.slice(0, 110) || turAd(c.komut) })),
      el("div", { class: "kunye-meta" }, el("span", { text: `${turAd(c.komut)} · ${c.etiket || ""}` }), el("span", { class: "mono", text: c.argumanlar ? c.argumanlar.filter((x) => !/arayuz-istem/.test(x)).join(" ") : "" }))),
    calismaTuru(c, 1));
  belge.replaceChildren(akis, sevkFormu(null));
}
async function calismaIzle(c) {
  // Bağlantı koparsa iş sunucuda sürüyor olabilir: durumu sor, sürüyorsa yeniden bağlan (sunucu her bağlantıda çıktının tamamını yollar)
  for (let deneme = 0; !c.bitis && deneme < 30; deneme++) {
    try {
      const r = await fetch(`/api/calisma/${c.kimlik}/akis`, { headers: { "X-Ortak-Anahtar": anahtar } });
      if (r.status === 404) { c.bitis = Date.now(); c.kod = c.kod ?? -1; c.cikti += "\n(sunucu bu çalışmayı tanımıyor; yeniden başlamış olabilir — iş listede görünür)"; break; }
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const okur = r.body.getReader(); const coz = new TextDecoder(); let tampon = "", ilk = true;
      for (;;) {
        const { value, done } = await okur.read();
        if (done) break;
        tampon += coz.decode(value, { stream: true });
        let i;
        while ((i = tampon.indexOf("\n")) >= 0) {
          const satir = tampon.slice(0, i); tampon = tampon.slice(i + 1);
          if (!satir) continue;
          const o = JSON.parse(satir);
          if (o.argumanlar) c.argumanlar = o.argumanlar;
          if (o.isId && !c.isId) { c.isId = o.isId; listeCiz(); }
          if (o.t != null) { c.cikti = ilk ? o.t : c.cikti + o.t; ilk = false; }
          if (o.son) { c.bitis = Date.now(); c.kod = o.kod; c.isId = o.isId; }
          for (const g of c.goruntuler || []) { g.cikti.textContent = c.cikti || "çalışıyor…"; g.cikti.classList.toggle("bitti", !!c.bitis); if (c.bitis) g.art.querySelector(".dugme-tehlike")?.remove(); }
        }
      }
    } catch { /* bağlantı koptu: aşağıda yeniden denenir */ }
    if (!c.bitis) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!c.bitis) { c.bitis = Date.now(); c.kod = c.kod ?? -1; }
  for (const g of c.goruntuler || []) { g.cikti.classList.add("bitti"); g.art.querySelector(".dugme-tehlike")?.remove(); }
  await islerYukle();
  kotaYukle();
  const y = yol();
  if (y.calisma === c.kimlik && c.isId) location.hash = `#/is/${encodeURIComponent(c.isId)}`;
  else if (c.konu) ciz();
}

// ---------------- sevk formu ----------------
const MODELLER = [
  ["Gemini (Antigravity)", [["neon", "Gemini Neon — dengeli", "gemini"], ["carbon", "Gemini Carbon — derin akıl yürütme", "gemini"], ["hydrogen", "Gemini Hydrogen — hızlı, ucuz", "gemini"]]],
  ["Claude (Antigravity, ayrı kota)", [["sonnet", "Claude Sonnet", "claude"], ["opus", "Claude Opus — pahalı", "claude"]]],
  ["ChatGPT (Codex)", [["normal", "ChatGPT normal — günlük kod", "codex"], ["guclu", "ChatGPT güçlü — karmaşık iş", "codex"], ["hafif", "ChatGPT hafif — kolay iş", "codex"]]],
];
const modelAilesi = (m) => { for (const [, l] of MODELLER) for (const [v, , a] of l) if (v === m) return a; return "gemini"; };
const SEKMELER = [["surdur", "Sürdür"], ["serbest", "Serbest"], ["hakem", "Hakem"], ["arastir", "Araştır"], ["tara", "Tara"], ["gorsel", "Görsel bak"]];

function sevkFormu(konu) {
  const surdurulebilir = konu && konu.son.saglayici === "agy" && konu.son.konusma;
  // Antigravity konuşmasının altında yalnız "Sürdür" olur; yeni iş "Yeni sevk"ten açılır (iki ayrı niyet karışmasın)
  let sekme = surdurulebilir ? "surdur" : D.sevkSekme && D.sevkSekme !== "surdur" ? D.sevkSekme : "serbest";
  const T = D.taslak;
  const form = el("form", { class: "sevk", "aria-label": "Sevk formu", onsubmit: (e) => { e.preventDefault(); gonder(); } });
  const sekmeler = el("div", { class: "sevk-sekmeler", role: "tablist" });
  const alanlar = el("div", { class: "sevk-alanlar" });
  const metin = el("textarea", { id: "sevk-metin", placeholder: "", "aria-label": "İstem", oninput: (e) => { T.metin = e.target.value; },
    onkeydown: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); gonder(); } } });
  metin.value = T.metin || "";
  const notSatir = el("span", { class: "not" });
  const dugme = el("button", { class: "dugme dugme-ana", type: "submit" }, "Gönder", el("kbd", { text: "Ctrl ↵" }));
  const hataKutu = el("div");

  const alan = (etiket, girdi, sinif = "") => el("label", { class: `alan ${sinif}` }, el("span", { text: etiket }), girdi);
  const metinGirdi = (ad, yer) => { const i = el("input", { type: "text", placeholder: yer, oninput: (e) => { T[ad] = e.target.value; } }); i.value = T[ad] || ""; return i; };
  const modelSec = () => {
    const s = el("select", { id: "sevk-model", onchange: (e) => { T.model = e.target.value; sevkKotaGuncelle(); } });
    for (const [grup, l] of MODELLER) { const g = el("optgroup", { label: grup }); for (const [v, t] of l) g.append(el("option", { value: v, text: t })); s.append(g); }
    s.value = T.model || "neon";
    return s;
  };
  const eforSec = (varsay) => {
    const s = el("select", { onchange: (e) => { T.efor = e.target.value; } });
    for (const [v, t] of [["", `Önerilen (${varsay})`], ["low", "Düşük"], ["medium", "Orta"], ["high", "Yüksek"], ["xhigh", "En yüksek"]]) s.append(el("option", { value: v, text: t }));
    s.value = T.efor || "";
    return s;
  };
  const zorla = el("label", { class: "onay tehlike", title: "Yalnız bu iş için %15 sınırını aşar." }, el("input", { type: "checkbox", id: "sevk-zorla" }), "%15 sınırını aş (zorla)");

  function sekmeCiz() {
    sekmeler.replaceChildren(...SEKMELER.filter(([v]) => (surdurulebilir ? v === "surdur" : v !== "surdur")).map(([v, t]) =>
      el("button", { type: "button", role: "tab", "aria-selected": String(v === sekme), text: t, onclick: () => { sekme = v; D.sevkSekme = v; sekmeCiz(); } })));
    const a = [];
    if (sekme === "surdur") {
      a.push(el("span", { class: "not" }, `Aynı konuşmada sürer · ${modelAd(konu.son.model)} · önceki turlar modelin belleğinde. Başka bir iş için `, el("a", { href: "#/yeni", text: "Yeni sevk" }), "."));
      metin.placeholder = "Devam sorusu ya da düzeltme notu…";
    } else if (sekme === "serbest") {
      a.push(alan("Model", modelSec()), alan("Efor", eforSec("orta")), alan("Klasör (isteğe bağlı)", metinGirdi("klasor", "D:\\proje — modelin okuyabileceği klasör"), "alan-genis"));
      metin.placeholder = "Ne yapılsın? Amaç, bağlam, istenen biçim…";
    } else if (sekme === "hakem") {
      const kim = el("select", { onchange: (e) => { T.kim = e.target.value; } });
      for (const [v, t] of [["gemini", "Gemini (Neon)"], ["codex", "ChatGPT (güçlü)"], ["ikili", "İkili: Gemini + ChatGPT"], ["claude", "Claude Sonnet"], ["auto", "Hangisi uygunsa"]]) kim.append(el("option", { value: v, text: t }));
      kim.value = T.kim || "gemini";
      a.push(alan("Depo (git klasörü)", metinGirdi("klasor", "D:\\dev\\proje"), "alan-genis"), alan("Hakem", kim),
        alan("Temel (isteğe bağlı)", metinGirdi("temel", "HEAD~1")),
        el("label", { class: "onay" }, el("input", { type: "checkbox", id: "sevk-kritik" }), "Kritik (ödeme, güvenlik)"));
      metin.placeholder = "Özellikle neye bakılsın? (isteğe bağlı) Commit’lenmemiş değişiklik denetlenir; commit’lendiyse Temel ver.";
    } else if (sekme === "arastir") {
      a.push(el("span", { class: "not", text: "Gemini Hydrogen web’de araştırır; kaynak adresleriyle döner." }));
      metin.placeholder = "Araştırma sorusu…";
    } else if (sekme === "tara") {
      a.push(alan("Klasör", metinGirdi("klasor", "D:\\dev\\proje\\logs"), "alan-genis"));
      metin.placeholder = "Ne aransın, nasıl özetlensin?";
    } else if (sekme === "gorsel") {
      a.push(alan("Görsel dosyası", metinGirdi("gorsel", "C:\\Users\\…\\ekran.png"), "alan-genis"));
      metin.placeholder = "Görselde neye bakılsın?";
    }
    if (sekme !== "surdur") a.push(zorla);
    alanlar.replaceChildren(...a);
    sevkKotaGuncelle();
  }

  async function gonder() {
    hataKutu.replaceChildren();
    const g = { metin: metin.value };
    const klasor = (T.klasor || "").trim();
    if (sekme === "surdur") { g.komut = "devam"; g.devamIs = konu.son.id; }
    else if (sekme === "serbest") { g.model = T.model || "neon"; const a = modelAilesi(g.model); g.komut = a; if (T.efor) g.efor = T.efor; if (klasor) g.klasor = klasor; }
    else if (sekme === "hakem") { g.komut = "hakem"; g.kim = T.kim || "gemini"; g.klasor = klasor; if ((T.temel || "").trim()) g.temel = T.temel.trim(); if ($("#sevk-kritik")?.checked) g.kritik = true; if (g.metin.trim()) g.odak = g.metin.trim(); }
    else if (sekme === "arastir") g.komut = "arastir";
    else if (sekme === "tara") { g.komut = "tara"; g.klasor = klasor; }
    else if (sekme === "gorsel") { g.komut = "gorsel-bak"; g.gorsel = (T.gorsel || "").trim(); }
    if (sekme !== "surdur" && $("#sevk-zorla")?.checked) {
      if (!confirm("Bu iş %15 kota sınırını aşabilir. Yalnız bu iş için zorlansın mı?")) return;
      g.zorla = true;
    }
    // kod hakemi konuşması notsuz da sürdürülebilir (güncel farkı yeniden denetletir)
    const hakemSurdur = sekme === "surdur" && /hakem/.test(konu.son.komut || "") && !/plan/.test(konu.son.komut || "");
    if (g.komut !== "hakem" && !hakemSurdur && !g.metin.trim()) { metin.focus(); return; }
    dugme.disabled = true;
    try {
      const { kimlik } = await api("/api/calistir", { method: "POST", body: JSON.stringify(g) });
      const etiket = g.komut === "devam" ? modelAd(konu.son.model) : g.komut === "hakem" ? `hakem ${g.kim}${g.kritik ? " kritik" : ""}` : g.model ? (MODELLER.flatMap(([, l]) => l).find(([v]) => v === g.model) || [, g.model])[1] : "";
      const c = { kimlik, komut: g.komut, metin: g.komut === "hakem" ? (g.odak || "") : g.metin, baslangic: Date.now(), cikti: "", bitis: null, kod: null, isId: null, etiket, konu: g.komut === "devam" ? konu.anahtar : null };
      D.calismalar.set(kimlik, c);
      T.metin = ""; metin.value = "";
      calismaIzle(c);
      if (c.konu) { const akis = $("#akis"); if (akis) { akis.append(calismaTuru(c, konu.turlar.length + 1)); akis.scrollTop = akis.scrollHeight; } listeCiz(); }
      else location.hash = `#/calisma/${kimlik}`;
    } catch (e) {
      hataKutu.replaceChildren(el("p", { class: "uyari", text: e.message }));
    } finally { dugme.disabled = false; }
  }
  form.append(sekmeler, alanlar, metin, hataKutu, el("div", { class: "sevk-alt" }, notSatir, dugme));
  form._notSatir = notSatir; form._sekme = () => sekme; form._konu = konu;
  sekmeCiz();
  return form;
}
function sevkKotaGuncelle() {
  const f = $(".sevk"); if (!f) return;
  const sekme = f._sekme();
  let aile = "gemini";
  if (sekme === "surdur") aile = f._konu?.son.aile || "gemini";
  else if (sekme === "serbest") aile = modelAilesi($("#sevk-model")?.value || "neon");
  else if (sekme === "gorsel") aile = "codex";
  else if (sekme === "hakem") aile = D.taslak.kim === "codex" ? "codex" : D.taslak.kim === "claude" ? "claude" : "gemini";
  const k = kalanKota(aile);
  const ad = { gemini: "Gemini", claude: "Antigravity Claude", codex: "ChatGPT (en iyi hesap)" }[aile];
  f._notSatir.replaceChildren(k == null ? `${ad}: kota bilinmiyor` :
    el("span", {}, `${ad}: kalan `, el("b", { class: "model-kota", text: yuzde(k) }), k - ESIK <= 0 ? " — sınırda, iş başlamaz" : ` · sınıra ${Math.round(k - ESIK)} puan`));
}

// ---------------- raporlar ----------------
async function raporCiz() {
  const ana = $("#ana");
  const gunSec = el("select", { "aria-label": "Dönem", onchange: (e) => { D.raporGun = +e.target.value; raporCiz(); } });
  for (const [v, t] of [[1, "Son 24 saat"], [7, "Son 7 gün"], [30, "Son 30 gün"]]) gunSec.append(el("option", { value: String(v), text: t }));
  gunSec.value = String(D.raporGun);
  const kap = el("div", { class: "rapor" }, el("div", { class: "rapor-bas" }, el("h1", { text: "Raporlar" }), gunSec), el("p", { class: "not", text: "yükleniyor…" }));
  ana.replaceChildren(kap);
  let r; try { r = await api(`/api/rapor?gun=${D.raporGun}`); } catch (e) { kap.lastChild.textContent = e.message; return; }
  const enCok = Math.max(1, ...r.maliyet.map((m) => m.b5));
  const mTablo = el("table", { class: "cizelge" },
    el("thead", {}, el("tr", {}, el("th", { text: "Model" }), el("th", { class: "sayi", text: "İş" }), el("th", { class: "sayi", text: "5s kota (puan)" }), el("th", { text: "" }), el("th", { class: "sayi", text: "Haftalık (puan)" }), el("th", { class: "sayi", text: "İş başına (5s)" }), el("th", { text: "Türler" }))),
    el("tbody", {}, ...r.maliyet.map((m) => el("tr", {},
      el("td", {}, el("span", { class: `hesap-isaret s-${m.saglayici === "codex" ? "codex" : m.model.startsWith("claude") ? "claude" : "gemini"}`, style: "display:inline-block;margin-right:8px" }), modelAd(m.model)),
      el("td", { class: "sayi", text: String(m.is) }), el("td", { class: "sayi", text: m.b5.toFixed(1) }),
      el("td", {}, el("div", { class: "cubuk-yer" }, el("div", { class: "cubuk", style: `width:${(m.b5 / enCok) * 100}%` }))),
      el("td", { class: "sayi", text: m.h.toFixed(1) }), el("td", { class: "sayi", text: (m.b5 / m.is).toFixed(1) }),
      el("td", { class: "not", text: Object.entries(m.turler).map(([t, n]) => `${turAd(t)} ${n}`).join(" · ") })))));
  const iTablo = el("table", { class: "cizelge" },
    el("thead", {}, el("tr", {}, el("th", { text: "Hakem modeli" }), el("th", { class: "sayi", text: "Denetim" }), el("th", { class: "sayi", text: "Doğru" }), el("th", { class: "sayi", text: "Yanlış" }), el("th", { class: "sayi", text: "Emin değil" }), el("th", { text: "Dağılım" }), el("th", { class: "sayi", text: "İsabet" }))),
    el("tbody", {}, ...r.isabet.map((m) => {
      const top = m.dogru + m.yanlis + m.emin || 1, karar = m.dogru + m.yanlis; // isabet yalnız doğrulananlar üzerinden
      return el("tr", {}, el("td", { text: modelAd(m.model) }), el("td", { class: "sayi", text: String(m.denetim) }), el("td", { class: "sayi", text: String(m.dogru) }), el("td", { class: "sayi", text: String(m.yanlis) }), el("td", { class: "sayi", text: String(m.emin) }),
        el("td", {}, el("div", { class: "isabet-cubuk", title: `${m.dogru} doğru, ${m.yanlis} yanlış, ${m.emin} emin değil` },
          el("span", { class: "dogru", style: `width:${(m.dogru / top) * 100}%` }), el("span", { class: "yanlis", style: `width:${(m.yanlis / top) * 100}%` }), el("span", { class: "emin", style: `width:${(m.emin / top) * 100}%` }))),
        el("td", { class: "sayi", text: karar ? `%${Math.round((m.dogru / karar) * 100)} · ${karar} bulgu` : "—" }));
    })));
  kap.replaceChildren(kap.firstChild,
    el("section", {}, el("h2", { class: "etiket", style: "margin-bottom:12px" }, el("span", { class: "no", text: "02" }), "Kota tüketimi — model başına"),
      r.maliyet.length ? mTablo : el("p", { class: "not", text: "Bu dönemde ölçüm yok." }),
      el("p", { class: "not", text: "Puan: işten önce ve sonra okunan kalan yüzde farkı. Farklı hesapların yüzdeleri toplanmaz; aynı modelin işleri toplanır." })),
    el("section", {}, el("h2", { class: "etiket", style: "margin-bottom:12px" }, el("span", { class: "no", text: "03" }), "Hakem isabeti — Claude’un doğrulamasına göre"),
      r.isabet.length ? iTablo : el("p", { class: "not", text: "Bu dönemde kayıt yok. Claude hakem bulgularını doğruladıktan sonra `ortak.sh isabet` ile kaydeder." })));
}

// ---------------- başlangıç ----------------
function saatTik() { const d = new Date(); $("#saat").textContent = `${iki(d.getHours())}:${iki(d.getMinutes())}`; }
async function basla() {
  if (!anahtar) return anahtarYok();
  $("#kota-yenile").addEventListener("click", () => kotaYukle(true));
  addEventListener("hashchange", ciz);
  addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() === "n" && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { e.preventDefault(); location.hash = "#/yeni"; }
  });
  saatTik(); setInterval(saatTik, 15_000);
  try { const l = await api("/api/calismalar"); for (const c of l) if (!c.bitis) { const o = { ...c, metin: "", cikti: "", etiket: "", konu: null }; D.calismalar.set(c.kimlik, o); calismaIzle(o); } } catch { return; }
  await islerYukle();
  ciz();
  kotaYukle();
  setInterval(() => { if (!document.hidden) islerYukle(); }, 15_000);
  setInterval(() => { if (!document.hidden) kotaYukle(); }, 60_000);
  setInterval(kotaCiz, 30_000);
}
basla();
