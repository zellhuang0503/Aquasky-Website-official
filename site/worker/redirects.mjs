// 舊站 .php 網址 → 新站網址的 301 轉址表與查詢函式。
// 純 ES module：沒有 npm 依賴、沒有 Node API，給 Cloudflare Worker 直接 import。
//
// 用法：
//   import { legacyRedirect } from './worker/redirects.mjs';
//   const to = legacyRedirect(new URL(request.url));   // 回傳新路徑字串，或 null（不是舊網址、或要讓它 404）
//   if (to) return Response.redirect(new URL(to, request.url), 301);
//
// 規則摘要（細節見 redirectTable）：
//   1. 語系：路徑第一段若是語系（/en/…、/zh/…、/ar-XA/…）以它為準；否則看 ?lang=；都沒有或不認得 → en。
//      lang=en|zh|es|fr|ru 照用，ar-XA → ar。新站網址一律 /<lang>/<path>。
//   2. index.php → /<lang>
//   3. <name>.php → /<lang>/<新站路徑>（redirectTable.pages；.php 檔名不分大小寫，輸出用新站真正的大小寫，例如 faq.php → /FAQ）
//   4. 沒有語系前綴的乾淨路徑 /LQCOL-PLUS、/certification → /en/<新站路徑>。
//      注意：沒有 .php 的路徑只有列在 wrangler.jsonc run_worker_first 的才會進 Worker（目前就這兩條）；
//      函式本身也能修 /faq、/en/faq 這類大小寫，但線上不會進來，不要以此為準。
//   5. news-detail.php?sid=N → 該語系那篇新聞；該語系沒有 → 該語系新聞列表 /<lang>/news/INDUSTRY
//      （注意：舊站 sid 是「每個語系各自一套編號」，zh 的 sid=161 與 en 的 sid=161 是不同文章，
//        所以不能跨語系退到 en 那篇，只能退到列表。）
//   6. videos-detail.php?sid=N → 該語系影片明細；沒有 → /<lang>/videos
//   7. products-det.php?sid=N → /en/products-det/<系列>/<型號>（只有英文有明細）；不認得的 sid → /en/products
//   8. certification_page.php?sid=4|6|7|8|9|10 → /<lang>/certification-page/<slug>；其他 sid → /<lang>/certification
//   9. accessories-det.php（封存裡沒出現過這種網址，保險起見）→ /en/accessories
//  10. 選型工具的後端／列印頁（sizing.php、select_api*.php、printpdf*.php…）→ /<lang>/sel_tools；sel_contact.php → /<lang>/contact
//  11. recode.php（驗證碼圖）→ null，讓它 404
//  12. 其餘任何 .php（含子目錄裡的）→ /<lang>（兜底，lang 不明就是 /en）
//  13. 沒有語系前綴的 /products-det/…、/accessories-det/… → /en/…（2026-12-12，選型工具內嵌路徑被 Google 抓成 404）
//
// 新聞／影片 sid 對照表由 src/content/news/<lang>/<CATEGORY>/*.json 掃出來（slug 結尾就是舊 sid），
// 每個目標都在 dist/ 驗證過真的存在。六個語系都有對照（2026-12-10 補上 es/fr/ru/ar；
// 這四個語系的舊 sid 也各自一套，GSC 實測 sid=42&lang=fr、sid=4&lang=es 的查詢與同編號新文章吻合）。

export const SUPPORTED_LANGS = ['en', 'zh', 'es', 'fr', 'ru', 'ar'];
const LANG_ALIASES = { 'ar-xa': 'ar', 'zh-tw': 'zh', 'zh-hant': 'zh', 'zh-hans': 'zh' };
const DEFAULT_LANG = 'en';

export const redirectTable = {
  // 首頁
  home: { php: 'index.php', to: '/<lang>' },

  // <name>.php（鍵一律小寫）→ /<lang> + 值。也用於沒有語系前綴的乾淨路徑（/LQCOL-PLUS → /en/LQCOL-PLUS）。
  pages: {
    'pumplus': '/PUMPLUS',
    'mega-plus': '/MEGA-PLUS',
    'giga-plus': '/GIGA-PLUS',
    'ro-plus': '/RO-PLUS',
    'thermal-plus': '/THERMAL-PLUS',
    'premium-plus': '/PREMIUM-PLUS',
    'solar-plus': '/SOLAR-PLUS',
    'hydro-plus': '/HYDRO-PLUS',
    'lqcol-plus': '/LQCOL-PLUS',
    'products': '/products',
    'certification': '/certification',
    'downloadpage': '/downloadpage',
    'dl-ce': '/dl-ce',
    'asme-ht': '/asme-ht',
    'sel_tools': '/sel_tools',
    'sel_unit_ps': '/sel_unit_ps',
    'sel_unit_vsd': '/sel_unit_vsd',
    'sel_unit_thermal': '/sel_unit_thermal',
    'contact': '/contact',
    'accessories': '/accessories',
    'about': '/about',
    'feature': '/feature',
    'faq': '/FAQ',
    'videos': '/videos',
    'supreme': '/supreme',
    'news': '/news/INDUSTRY',
  },

  // 選型工具的後端 API／列印頁 → /<lang>/sel_tools
  selectionTools: ['sizing.php', 'sizing_bar.php', 'select_api2.php', 'select_api_vsd.php', 'select_api_thermal.php', 'printpdf.php', 'printpdfvsd.php', 'printpdfthermal.php'],
  selContact: { php: 'sel_contact.php', to: '/<lang>/contact' },

  // 驗證碼圖：不轉址，回 null 讓它 404
  notFound: ['recode.php'],

  // certification_page.php?sid=N → /<lang>/certification-page/<slug>（來源：src/data/pages/certification-page-*.json 的 source.url）
  certificationBySid: {
    4: '/certification-page/iso-9001-eurocert',
    6: '/certification-page/kc-korea',
    7: '/certification-page/acs-france',
    8: '/certification-page/wras-uk',
    9: '/certification-page/watermark-australia',
    10: '/certification-page/psb-singapore',
  },
  certificationFallback: '/certification',

  // products-det.php?sid=N&pdcl=24 → /en/products-det/<系列>/<型號>（只有英文有明細）
  // 來源：封存新聞正文（PREMIUM-PLUS 介紹文）裡的連結文字；其他系列舊站本來就用乾淨網址 /en/products-det/<系列>/<型號>，沒有 sid 形式。
  productsBySid: {
    107: '/products-det/premium-plus/ROT-4SS',
    108: '/products-det/premium-plus/ROT-6SS',
    109: '/products-det/premium-plus/APT-18SS',
    110: '/products-det/premium-plus/APT-24SS',
    111: '/products-det/premium-plus/APT-18HSS',
    112: '/products-det/premium-plus/APT-24HSS',
    119: '/products-det/premium-plus/APT-8SS',
  },
  productsFallback: '/products',

  // accessories-det.php：封存裡沒有這種網址；有的話一律回配件列表
  accessoriesDetFallback: '/accessories',

  // news-detail.php?sid=N → { lang: 新路徑 }。sid 每個語系各自一套編號，只查該語系；沒有就退到 newsFallback。
  newsFallback: '/news/INDUSTRY',
  newsBySid: {
  1: { en: "/news-detail/EXHIBITIONS/2016-ahr-expo-orlando-1", es: "/news-detail/INDUSTRY/la-diferencia-entre-tanques-de-presin-de-vejiga-y-de-diafragmaaquasky-1", fr: "/news-detail/INDUSTRY/la-diffrence-entre-les-rservoirs-pression-vessie-et-diaphragmeaquasky-1", ru: "/news-detail/INDUSTRY/aquasky-1" },
  2: { en: "/news-detail/EXHIBITIONS/wqa-convention-exposition-2016-2", es: "/news-detail/INDUSTRY/cul-es-la-diferencia-entre-una-vlvula-de-alivio-y-una-vlvula-de-seguridad-aquasky-2", fr: "/news-detail/INDUSTRY/quelle-est-la-diffrence-entre-une-soupape-de-dcharge-et-une-soupape-de-scurit-aquasky-2", ru: "/news-detail/INDUSTRY/aquasky-2" },
  3: { en: "/news-detail/EXHIBITIONS/mce-exhibition-2016-3", es: "/news-detail/INDUSTRY/cmo-seleccionar-el-tamao-del-tanque-de-presin-aquasky-3", fr: "/news-detail/INDUSTRY/comment-choisir-la-taille-dun-rservoir-sous-pression-aquasky-3", ru: "/news-detail/INDUSTRY/aquasky-3" },
  4: { en: "/news-detail/EXHIBITIONS/asean-sustainable-energy-week-2016-4", es: "/news-detail/INDUSTRY/cmo-establecer-una-presin-de-aire-correcta-dentro-de-su-tanque-de-presin-aquasky-4", fr: "/news-detail/INDUSTRY/comment-dfinir-une-pression-dair-correcte-lintrieur-de-votre-rservoir-sous-pression-aquasky-4", ru: "/news-detail/INDUSTRY/aquasky-4" },
  5: { en: "/news-detail/EXHIBITIONS/ngwa-2016-groundwater-week-5", es: "/news-detail/INDUSTRY/la-diferencia-entre-controlador-de-presin-y-flotador-aquasky-5", fr: "/news-detail/INDUSTRY/la-diffrence-entre-le-rgulateur-de-pression-et-le-flotteur-aquasky-5", ru: "/news-detail/INDUSTRY/aquasky-5" },
  6: { en: "/news-detail/INDUSTRY/the-shield-coating-tank-6", es: "/news-detail/INDUSTRY/serie-aquasky-pumplus-certificada-por-nsfansi-372-componentes-del-sistema-de-agua-potable-contenido-de-plomo-aquasky-6", fr: "/news-detail/INDUSTRY/srie-aquasky-pumplus-certifie-par-nsfansi-372-composants-du-systme-deau-potable-teneur-en-plomb-aquasky-6", ru: "/news-detail/INDUSTRY/aquasky-pumplus-nsfansi-372-aquasky-6" },
  7: { en: "/news-detail/EXHIBITIONS/las-vegas-convention-center-las-vegas-usa-7", es: "/news-detail/INDUSTRY/cmo-puedo-aumentar-la-presin-del-agua-en-mi-hogar-aquasky-7", fr: "/news-detail/INDUSTRY/comment-puis-je-augmenter-la-pression-de-leau-chez-moi-aquasky-7", ru: "/news-detail/INDUSTRY/aquasky-7" },
  8: { en: "/news-detail/EXHIBITIONS/wqa-aquatech-usa-8", es: "/news-detail/INDUSTRY/carbono-neutral-versus-net-zero-neto-ceroaquasky-8", fr: "/news-detail/INDUSTRY/carbon-neutre-vs-net-zro-aquasky-8", ru: "/news-detail/INDUSTRY/aquasky-8" },
  9: { en: "/news-detail/INDUSTRY/nitrosamines-free-technology-9", es: "/news-detail/INDUSTRY/aquasky-obtiene-el-informe-de-opinin-de-verificacin-iso-14064-12018-para-las-emisiones-de-gases-de-efecto-invernadero-un-paso-esencial-hacia-una-operacin-sostenible-aquasky-9", fr: "/news-detail/INDUSTRY/aquasky-obtient-le-rapport-de-vrification-iso-14064-12018-sur-les-missions-de-gaz-effet-de-serre-un-pas-essentiel-vers-une-exploitation-durableaquasky-9", ru: "/news-detail/INDUSTRY/aquasky-iso-14064-12018-aquasky-9" },
  10: { en: "/news-detail/INDUSTRY/pumplus-series-certified-by-nsf-10", es: "/news-detail/INDUSTRY/es-un-sistema-de-bomba-de-agua-de-frecuencia-variable-mejor-que-una-operacin-con-tanque-de-presin-aquasky-10", fr: "/news-detail/INDUSTRY/un-systme-de-pompe-eau-frquence-variable-est-il-meilleur-quune-opration-de-rservoir-sous-pression-aquasky-10", ru: "/news-detail/INDUSTRY/aquasky-10" },
  11: { en: "/news-detail/INDUSTRY/obtained-the-kc-certificate-for-the-pressure-tanks-11", es: "/news-detail/INDUSTRY/beneficios-de-llenar-el-tanque-de-presin-de-agua-potable-con-precarga-de-nitrgenoaquasky-11", fr: "/news-detail/INDUSTRY/avantages-du-rservoir-de-pression-deau-potable-prcharg-avec-de-lazoteaquasky-11", ru: "/news-detail/INDUSTRY/aquasky-11" },
  12: { en: "/news-detail/EXHIBITIONS/2018-ahr-exhibition-12", es: "/news-detail/INDUSTRY/cmo-ajustar-correctamente-su-interruptor-de-presin-aquasky-12", fr: "/news-detail/INDUSTRY/comment-ajuster-correctement-votre-interrupteur-de-pression-aquasky-12", ru: "/news-detail/INDUSTRY/aquasky-12" },
  13: { en: "/news-detail/EXHIBITIONS/aquaskysuccessful-ahr-2018-13", es: "/news-detail/INDUSTRY/qu-tamao-de-bomba-de-pozo-necesita-aquasky-13", fr: "/news-detail/INDUSTRY/quelle-taille-de-pompe-de-puits-vous-faut-il-aquasky-13", ru: "/news-detail/INDUSTRY/aquasky-13" },
  14: { en: "/news-detail/EXHIBITIONS/aquaskymce-mostra-convegno-expocomfort-14", es: "/news-detail/INDUSTRY/qu-es-la-directiva-de-equipos-a-presin-ped-aquasky-14", fr: "/news-detail/INDUSTRY/quest-ce-que-la-directive-sur-les-quipements-sous-pression-dep-aquasky-14", ru: "/news-detail/INDUSTRY/ped-aquasky-14" },
  15: { en: "/news-detail/INDUSTRY/aquasky2018-pumplus-catalog-available-for-download-now-15", es: "/news-detail/INDUSTRY/feliz-navidad-y-prspero-ao-nuevo-2024-aquasky-15", fr: "/news-detail/INDUSTRY/joyeux-nol-et-bonne-anne-2024-aquasky-15", ru: "/news-detail/INDUSTRY/2024-aquasky-15" },
  16: { en: "/news-detail/INDUSTRY/how-to-select-pressure-tank-sizeaquasky-pumplus-16", es: "/news-detail/INDUSTRY/excelencia-en-calefaccin-hidrnica-eleve-el-confort-de-su-hogar-con-los-tanques-hydro-plus-aquasky-16", fr: "/news-detail/INDUSTRY/excellence-du-chauffage-hydronique-rehaussez-le-confort-de-votre-maison-avec-les-rservoirs-hydro-plus-aquasky-16", ru: "/news-detail/INDUSTRY/hydro-plus-aquasky-16" },
  17: { en: "/news-detail/INDUSTRY/how-to-set-a-correct-air-pressure-inside-your-pressure-tankaquasky-pumplus-17", es: "/news-detail/INDUSTRY/aviso-de-cambio-de-diseo-del-tanque-de-presin-aquasky-40l-aquasky-17", fr: "/news-detail/INDUSTRY/avis-de-changement-de-conception-du-rservoir-sous-pression-aquasky-40l-aquasky-17", ru: "/news-detail/INDUSTRY/aquasky-40l-aquasky-17" },
  18: { en: "/news-detail/INDUSTRY/nsf-structure-test-passedaquasky-is-the-world-leader-in-pressure-tank-safety-18", es: "/news-detail/INDUSTRY/acerca-del-tanque-de-diafragmaaquasky-18", fr: "/news-detail/INDUSTRY/propos-du-rservoir-diaphragme-aquasky-18", ru: "/news-detail/INDUSTRY/aquasky-18" },
  19: { en: "/news-detail/INDUSTRY/aquaskys-pressure-tank-is-certified-by-nsf-international-19", es: "/news-detail/INDUSTRY/equilibrio-entre-beneficio-y-propsito-el-papel-del-esg-en-las-empresas-modernas-aquasky-19", fr: "/news-detail/INDUSTRY/quilibrer-le-profit-et-la-finalit-le-rle-de-lesg-dans-les-entreprises-modernes-aquasky-19", ru: "/news-detail/INDUSTRY/esg-aquasky-19" },
  20: { en: "/news-detail/INDUSTRY/how-does-a-pressure-tank-work-inside-a-pump-system-20", es: "/news-detail/INDUSTRY/neutralidad-de-carbono-otorgando-alas-verdes-al-desarrollo-sostenibleaquasky-20", fr: "/news-detail/INDUSTRY/neutralit-carbone-donnant-des-ailes-vertes-au-dveloppement-durableaquasky-20", ru: "/news-detail/INDUSTRY/aquasky-20" },
  21: { en: "/news-detail/INDUSTRY/what-is-a-pressure-tank-aquasky-pumplus-pressure-tank-21", es: "/news-detail/INDUSTRY/feliz-ao-del-dragn-aquasky-21", fr: "/news-detail/INDUSTRY/bonne-anne-du-dragon-aquasky-21", ru: "/news-detail/INDUSTRY/aquasky-21" },
  22: { en: "/news-detail/EXHIBITIONS/the-big-5-international-building-construction-show-2018-in-dubai-22", es: "/news-detail/INDUSTRY/cmo-elegir-el-tanque-de-presin-del-tamao-adecuado-para-su-sistema-de-pozoaquasky-22", fr: "/news-detail/INDUSTRY/comment-choisir-la-bonne-taille-de-rservoir-sous-pression-pour-votre-systme-de-puitsaquasky-22", ru: "/news-detail/INDUSTRY/aquasky-22" },
  23: { en: "/news-detail/EXHIBITIONS/new-product-shows-in-ngwa-2018-groundwater-week-23", es: "/news-detail/INDUSTRY/acerca-de-los-tanques-de-expansin-trmicaaquasky-23", fr: "/news-detail/INDUSTRY/propos-des-rservoirs-dexpansion-thermique-aquasky-23", ru: "/news-detail/INDUSTRY/aquasky-23" },
  24: { en: "/news-detail/INDUSTRY/aquasky-new-product-apt-450-launched-24", es: "/news-detail/INDUSTRY/garantizando-agua-limpia-y-potable-tanques-de-presin-certificados-por-nsfaquasky-24", fr: "/news-detail/INDUSTRY/garantir-une-eau-propre-et-potable-rservoirs-sous-pression-certifis-nsfaquasky-24", ru: "/news-detail/INDUSTRY/nsfaquasky-24" },
  25: { en: "/news-detail/INDUSTRY/benefits-of-potable-water-pressure-tank-filling-with-nitrogen-pre-charge-25", es: "/news-detail/INDUSTRY/agricultura-utilizacin-de-tanques-de-presin-para-riego-y-almacenamiento-de-agua-aquasky-25", fr: "/news-detail/INDUSTRY/agriculture-utilisation-de-rservoirs-sous-pression-pour-lirrigation-et-le-stockage-de-leau-aquasky-25", ru: "/news-detail/INDUSTRY/aquasky-25" },
  26: { en: "/news-detail/EXHIBITIONS/aquasky-is-going-to-ahr-expo-2019-26", es: "/news-detail/INDUSTRY/mejorando-las-operaciones-mineras-con-los-tanques-de-presin-mega-plus-de-alta-presin-aquasky-26", fr: "/news-detail/INDUSTRY/amlioration-des-oprations-minires-avec-les-rservoirs-haute-pression-mega-plus-aquasky-26", ru: "/news-detail/INDUSTRY/mega-plus-aquasky-26" },
  27: { en: "/news-detail/INDUSTRY/how-to-know-your-reverse-osmosis-tank-is-not-functioning-27", es: "/news-detail/INDUSTRY/tanques-de-presin-de-alta-presin-mega-plus-16-bar-garantizando-un-suministro-de-agua-fiable-para-edificios-de-gran-alturaaquasky-27", fr: "/news-detail/INDUSTRY/rservoirs-sous-pression-haute-pression-mega-plus-16-bar-garantir-une-alimentation-en-eau-fiable-pour-les-immeubles-de-grande-hauteuraquasky-27", ru: "/news-detail/INDUSTRY/mega-plus-16-aquasky-27" },
  28: { en: "/news-detail/EXHIBITIONS/aquasky-successful-ahr-expo-2019-28", es: "/news-detail/INDUSTRY/mejorando-la-eficiencia-del-flujo-de-agua-el-papel-clave-de-los-tanques-de-presinaquasky-28", fr: "/news-detail/INDUSTRY/amliorer-lefficacit-du-dbit-deau-le-rle-cl-des-rservoirs-sous-pressionaquasky-28", ru: "/news-detail/INDUSTRY/aquasky-28" },
  29: { en: "/news-detail/EXHIBITIONS/ish-trade-fair-in-frankfurt-29", es: "/news-detail/INDUSTRY/resolucin-de-problemas-y-mantenimiento-de-tanques-de-almacenamiento-ro-garantizando-una-eficiencia-ptima-en-la-filtracin-de-aguaaquasky-29", fr: "/news-detail/INDUSTRY/dpannage-et-entretien-des-rservoirs-de-stockage-ro-assurer-une-efficacit-optimale-de-filtration-de-leauaquasky-29", ru: "/news-detail/INDUSTRY/aquasky-29" },
  30: { en: "/news-detail/EXHIBITIONS/wqa-convention-exposition-pressure-tanks-in-aquasky-30", es: "/news-detail/INDUSTRY/por-qu-la-sostenibilidad-importa-ahora-ms-que-nunca-el-papel-de-aquasky-aquasky-30", fr: "/news-detail/INDUSTRY/pourquoi-la-durabilit-est-plus-importante-que-jamais-le-rle-daquasky-aquasky-30", ru: "/news-detail/INDUSTRY/aquasky-aquasky-30" },
  31: { en: "/news-detail/INDUSTRY/contact-with-aquasky-in-australia-ozwater-exhibition-31", es: "/news-detail/INDUSTRY/introduccin-al-tanque-de-pozo-pumplus-de-aquasky-aquasky-31", fr: "/news-detail/INDUSTRY/introduction-au-rservoir-de-puits-pumplus-par-aquasky-aquasky-31", ru: "/news-detail/INDUSTRY/pumplus-aquasky-aquasky-31" },
  32: { en: "/news-detail/INDUSTRY/how-can-you-check-if-the-internal-rubber-diaphragm-of-an-expansion-vessel-is-broken-32", es: "/news-detail/INDUSTRY/mecanismo-de-ajuste-en-frontera-por-carbono-cbam-aquasky-32", fr: "/news-detail/INDUSTRY/mcanisme-dajustement-carbone-aux-frontires-de-lue-macf-aquasky-32", ru: "/news-detail/INDUSTRY/cbam-aquasky-32" },
  33: { en: "/news-detail/INDUSTRY/about-california-proposition-65-prop-65-aquasky-33", es: "/news-detail/INDUSTRY/poltica-climtica-de-ee-uu-ley-de-competencia-limpia-ccaaquasky-33", fr: "/news-detail/INDUSTRY/politique-climatique-des-tats-unis-clean-competition-act-ccaaquasky-33", ru: "/news-detail/INDUSTRY/cca-aquasky-33" },
  34: { en: "/news-detail/INDUSTRY/aquasky-new-product-packaging-released-34", es: "/news-detail/INDUSTRY/tanques-de-presin-mega-plus-16-bar-revolucionando-la-gestin-del-agua-en-diversas-industrias-aquasky-34", fr: "/news-detail/INDUSTRY/rservoirs-pression-mega-plus-16-bar-rvolutionner-la-gestion-de-leau-dans-les-industries-aquasky-34", ru: "/news-detail/INDUSTRY/mega-plus-16-bar-aquasky-34" },
  35: { en: "/news-detail/EXHIBITIONS/aquatech-amsterdam-exhibitionaquasky-pumplus-pressure-tank-35", es: "/news-detail/INDUSTRY/tanques-thermal-plus-protegiendo-tu-sistema-de-agua-caliente-aquasky-35", fr: "/news-detail/INDUSTRY/rservoirs-thermal-plus-protger-votre-systme-deau-chaude-aquasky-35", ru: "/news-detail/INDUSTRY/thermal-plus-aquasky-35" },
  36: { en: "/news-detail/EXHIBITIONS/aquasky-successful-aquatech-amsterdam-2019-36", es: "/news-detail/INDUSTRY/por-qu-est-aumentando-el-flete-martimo-a-mediados-de-2024-aquasky-36", fr: "/news-detail/INDUSTRY/pourquoi-les-frais-de-transport-maritime-augmentent-ils-en-milieu-danne-2024-aquasky-36", ru: "/news-detail/INDUSTRY/2024-aquasky-36" },
  37: { en: "/news-detail/EXHIBITIONS/the-big-5-international-building-construction-show-2019-in-dubai-37", es: "/news-detail/INDUSTRY/la-importancia-de-los-estndares-esg-para-el-futuro-de-las-empresas-aquasky-como-modelo-para-los-estndares-esg-aquasky-37", fr: "/news-detail/INDUSTRY/limportance-des-normes-esg-pour-lavenir-des-entreprises-aquasky-comme-modle-pour-les-normes-esg-aquasky-37", ru: "/news-detail/INDUSTRY/esg-aquasky-esg-aquasky-37" },
  38: { en: "/news-detail/EXHIBITIONS/aqausky-attending-ngwa-2019-groundwater-week-38", es: "/news-detail/INDUSTRY/soluciones-de-refrigeracin-para-centros-de-datos-tanques-de-expansin-lqcolplus-de-aquasky-en-sistemas-de-refrigeracin-lquida-aquasky-38", fr: "/news-detail/INDUSTRY/solutions-de-refroidissement-pour-centres-de-donnes-les-rservoirs-dexpansion-lqcolplus-daquasky-dans-les-systmes-de-refroidissement-liquide-aquasky-38", ru: "/news-detail/INDUSTRY/aquasky-lqcolplus-aquasky-38" },
  39: { en: "/news-detail/EXHIBITIONS/successful-ngwa-2019-groundwater-week-39", es: "/news-detail/INDUSTRY/explorando-sistemas-de-calefaccin-solar-aquasky-39", fr: "/news-detail/INDUSTRY/explorer-les-systmes-de-chauffage-solaireaquasky-39", ru: "/news-detail/INDUSTRY/aquasky-39" },
  40: { en: "/news-detail/INDUSTRY/getting-ce-certified-aquaksky-40", es: "/news-detail/INDUSTRY/diferencias-entre-el-tanque-de-expansin-solar-y-el-tanque-de-calefaccin-hidrnica-aquasky-40", fr: "/news-detail/INDUSTRY/diffrences-entre-les-rservoirs-dexpansion-solaires-et-les-rservoirs-de-chauffage-hydronique-aquasky-40", ru: "/news-detail/INDUSTRY/aquasky-40" },
  41: { en: "/news-detail/INDUSTRY/aquasky-getting-acs-sanitary-conformity-certified-attestation-de-conformit-sanitaire-in-french-41", es: "/news-detail/INDUSTRY/feliz-navidad-y-prspero-ao-nuevo-2025-aquasky-41", fr: "/news-detail/INDUSTRY/joyeux-nol-et-bonne-anne-2025-aquasky-41", ru: "/news-detail/INDUSTRY/merry-christmas-and-happy-new-year-2025-aquasky-41" },
  42: { en: "/news-detail/EXHIBITIONS/ahr-expo-2020aquasky-42", es: "/news-detail/INDUSTRY/introduccin-al-polipropileno-pp-aquasky-42", fr: "/news-detail/INDUSTRY/prsentation-du-polypropylne-pp-aquasky-42", ru: "/news-detail/INDUSTRY/pp-aquasky-42" },
  43: { en: "/news-detail/INDUSTRY/aquasky-pressure-tank-100l-design-change-notice-43", es: "/news-detail/INDUSTRY/feliz-ao-del-serpiente-2025-aquasky-43", fr: "/news-detail/INDUSTRY/heureuse-anne-du-serpent-2025-aquasky-43", ru: "/news-detail/INDUSTRY/2025-aquasky-43" },
  44: { en: "/news-detail/INDUSTRY/aquasky-pumplus-new-product-apt-100h-44", es: "/news-detail/INDUSTRY/aquasky-completa-con-xito-la-auditora-anual-iso-90012015-en-2024-aquasky-44", fr: "/news-detail/INDUSTRY/aquasky-russit-avec-succs-laudit-annuel-iso-90012015-en-2024-aquasky-44", ru: "/news-detail/INDUSTRY/aquasky-iso-90012015-2024-aquasky-44" },
  45: { en: "/news-detail/INDUSTRY/how-big-a-pressure-tank-do-i-need-aquasky-45", es: "/news-detail/INDUSTRY/introduccin-al-tanque-de-expansin-para-sistemas-de-enfriamiento-lquido-lqcol-plus-aquasky-45", fr: "/news-detail/INDUSTRY/introduction-au-rservoir-dexpansion-du-systme-de-refroidissement-liquide-lqcol-plus-aquasky-45", ru: "/news-detail/INDUSTRY/lqcol-plus-aquasky-45" },
  46: { en: "/news-detail/INDUSTRY/what-is-a-pressure-tank-used-for-aquasky-46", es: "/news-detail/INDUSTRY/corte-de-agua-en-kaohsiung-por-qu-es-esencial-un-sistema-de-almacenamiento-de-agua-aquasky-46", fr: "/news-detail/INDUSTRY/panne-deau-kaohsiung-pourquoi-un-systme-de-stockage-deau-est-essentiel-aquasky-46", ru: "/news-detail/INDUSTRY/aquasky-46" },
  47: { en: "/news-detail/INDUSTRY/how-long-does-a-good-pressure-tank-last-aquasky-47", es: "/news-detail/EXHIBITIONS/ish-frankfurt-2025-soluciones-para-un-futuro-sostenible-aquasky-47", fr: "/news-detail/EXHIBITIONS/ish-frankfurt-2025-solutions-pour-un-avenir-durable-aquasky-47", ru: "/news-detail/EXHIBITIONS/ish-frankfurt-2025-aquasky-47" },
  48: { en: "/news-detail/INDUSTRY/is-a-bigger-water-pressure-tank-better-aquasky-tells-you-48", es: "/news-detail/INDUSTRY/introduccin-a-la-serie-premium-plus-de-aquasky-aquasky-48", fr: "/news-detail/INDUSTRY/introduction-la-srie-premium-plus-de-rservoirs-daquasky-aquasky-48", ru: "/news-detail/INDUSTRY/premium-plus-aquasky-aquasky-48" },
  49: { en: "/news-detail/INDUSTRY/will-a-bigger-pressure-tank-increase-water-pressure-aquasky-pressure-tank-49", es: "/news-detail/INDUSTRY/la-poltica-arancelaria-de-trump-2025-lo-que-significa-para-el-comercio-global-aquasky-49", fr: "/news-detail/INDUSTRY/la-politique-tarifaire-de-trump-en-2025-implications-pour-le-commerce-mondial-aquasky-49", ru: "/news-detail/INDUSTRY/2025-aquasky-49" },
  50: { en: "/news-detail/INDUSTRY/is-a-pressure-tank-necessary-aquasky-pressure-tank-50", es: "/news-detail/INDUSTRY/asia-experimenta-una-nueva-ola-de-covid-19-aumento-de-casos-en-hong-kong-singapur-china-y-tailandia-aquasky-50", fr: "/news-detail/INDUSTRY/lasie-face-une-nouvelle-vague-de-covid-19-hausse-des-cas-hong-kong-singapour-en-chine-et-en-thalande-aquasky-50", ru: "/news-detail/INDUSTRY/covid-19-aquasky-50" },
  51: { en: "/news-detail/INDUSTRY/aquasky-has-passed-peds-annual-audit-51", es: "/news-detail/INDUSTRY/el-repunte-del-dlar-taiwans-en-mayo-y-junio-de-2025-aquasky-51", fr: "/news-detail/INDUSTRY/forte-apprciation-du-dollar-tawanais-en-mai-et-juin-2025-aquasky-51", ru: "/news-detail/INDUSTRY/2025-aquasky-51" },
  52: { en: "/news-detail/INDUSTRY/getting-watermark-certified-australia-new-zealandaquasky-52", es: "/news-detail/INDUSTRY/aviso-de-vacaciones-de-verano-2025aquasky-52", fr: "/news-detail/INDUSTRY/avis-de-fermeture-estivale-2025aquasky-52", ru: "/news-detail/INDUSTRY/2025-aquasky-52" },
  53: { en: "/news-detail/INDUSTRY/aquasky-new-online-selection-tool-is-ready-53", es: "/news-detail/INDUSTRY/el-contenedor-de-aquasky-aterriza-en-la-playa-de-guyarat-india-una-demostracin-no-planificada-de-durabilidad-53", fr: "/news-detail/INDUSTRY/un-conteneur-aquasky-chou-sur-une-plage-du-gujarat-en-inde-une-dmonstration-inattendue-de-durabilit-53", ru: "/news-detail/INDUSTRY/aquasky-53" },
  54: { en: "/news-detail/INDUSTRY/why-aquasky-only-fills-pure-nitrogen-in-the-pressure-tankpressure-tank-aquasky-54", es: "/news-detail/INDUSTRY/certificacin-watermark-ahora-actualizada-a-watermark-sin-plomo-lf-australia-y-nueva-zelanda-aquasky-54", fr: "/news-detail/INDUSTRY/certification-watermark-maintenant-mise-niveau-vers-watermark-sans-plomb-lf-australie-et-nouvelle-zlande-aquasky-54", ru: "/news-detail/INDUSTRY/watermark-watermark-lf-aquasky-54" },
  55: { en: "/news-detail/INDUSTRY/the-water-storage-zoom-secret-of-the-diaphragm-pressure-tanksaquasky-55", es: "/news-detail/INDUSTRY/feliz-navidad-y-prspero-ao-nuevo-2026-aquasky-55", fr: "/news-detail/INDUSTRY/joyeux-nol-et-bonne-anne-2026-aquasky-55", ru: "/news-detail/INDUSTRY/2026-aquasky-55" },
  56: { en: "/news-detail/INDUSTRY/covid-19-news-aquasky-56", es: "/news-detail/INDUSTRY/xito-en-la-renovacin-de-la-certificacin-acs-attestation-de-conformit-sanitaire-garantizando-la-conformidad-continua-en-francia-aquasky-56", fr: "/news-detail/INDUSTRY/renouvellement-russi-de-la-certification-acs-attestation-de-conformit-sanitaire-garantie-de-conformit-continue-en-france-aquasky-56", ru: "/news-detail/INDUSTRY/acs-attestation-de-conformit-sanitaire-aquasky-56" },
  57: { en: "/news-detail/INDUSTRY/why-do-we-need-a-pressure-tank-aquasky-57", es: "/news-detail/INDUSTRY/aquasky-galardonada-con-el-24-premio-mano-de-oro-de-taichung-57", fr: "/news-detail/INDUSTRY/aquasky-honore-par-le-24me-taichung-golden-hand-award-aquasky-57", ru: "/news-detail/INDUSTRY/aquasky-24-aquasky-57" },
  58: { en: "/news-detail/INDUSTRY/shipping-trends-newsaquasky-58", es: "/news-detail/INDUSTRY/dando-la-bienvenida-al-2026-feliz-ao-nuevo-y-el-ao-del-caballo-aquasky-58", fr: "/news-detail/INDUSTRY/bienvenue-en-2026-bonne-anne-et-anne-du-cheval-aquasky-58", ru: "/news-detail/INDUSTRY/2026-aquasky-58" },
  59: { en: "/news-detail/INDUSTRY/how-do-you-check-your-pressure-tanks-air-pressure-aquasky-59", es: "/news-detail/INDUSTRY/descripcin-general-del-tanque-de-presin-de-diafragma-de-alta-presin-giga-plus-de-25-baresaquasky-59", fr: "/news-detail/INDUSTRY/prsentation-du-rservoir-diaphragme-haute-pression-giga-plus-25-baraquasky-59", ru: "/news-detail/INDUSTRY/giga-plus-25-aquasky-59" },
  60: { en: "/news-detail/INDUSTRY/what-is-the-pressure-equipment-directive-ped-aquasky-60" },
  61: { en: "/news-detail/INDUSTRY/covid-19-vaccine-injection-rate-and-business-travel-openingaquasky-61" },
  62: { en: "/news-detail/INDUSTRY/theory-of-pressure-controlleraquasky-62" },
  63: { en: "/news-detail/INDUSTRY/international-commodities-soaring-steel-paper-pulp-plastic-rubber-aquasky-63" },
  64: { en: "/news-detail/INDUSTRY/rubber-diaphragm-elongation-aquasky-64" },
  65: { en: "/news-detail/INDUSTRY/about-iapmo-rtaquasky-65" },
  66: { en: "/news-detail/INDUSTRY/aquasky-has-passed-nsf-58s-annual-audit-66" },
  67: { en: "/news-detail/INDUSTRY/aquasky-has-successfully-passed-the-quality-management-systems-iso-90012015-annual-audit-67" },
  68: { en: "/news-detail/INDUSTRY/vaccination-rate-in-different-countries-part-ii-aquasky-68" },
  69: { en: "/news-detail/INDUSTRY/the-impact-of-the-2021-suez-canal-obstruction-on-shippingaquasky-69" },
  71: { en: "/news-detail/INDUSTRY/the-difference-between-bladder-and-diaphragm-pressure-tanksaquasky-71" },
  72: { en: "/news-detail/INDUSTRY/lithuania-presents-vaccine-to-taiwan-aquasky-72" },
  73: { en: "/news-detail/INDUSTRY/price-trend-of-raw-materials-steel-copper-and-paper-aquasky-73" },
  74: { en: "/news-detail/INDUSTRY/about-nsf-international-aquasky-74" },
  75: { en: "/news-detail/INDUSTRY/how-does-pp-liner-work-in-a-diaphragm-pressure-tank-aquasky-75" },
  76: { en: "/news-detail/INDUSTRY/simple-vaccine-principle-why-does-the-vaccine-need-two-doses-to-have-complete-protection-aquasky-76" },
  77: { en: "/news-detail/INDUSTRY/the-difference-between-pressure-controller-and-float-aquasky-77" },
  78: { en: "/news-detail/INDUSTRY/aquasky-pressure-tank-80l-design-change-notice-aquasky-78" },
  79: { en: "/news-detail/INDUSTRY/can-the-air-pre-charge-pressure-of-the-tank-be-modified-aquasky-79" },
  80: { en: "/news-detail/INDUSTRY/is-a-variable-frequency-system-water-pump-better-than-a-pressure-tank-operation-aquasky-80" },
  81: { en: "/news-detail/INDUSTRY/aquasky-has-passed-watermark-annual-audit-aquasky-81" },
  82: { en: "/news-detail/INDUSTRY/stainless-steel-connector-water-tank-aquasky-82" },
  83: { en: "/news-detail/INDUSTRY/reasons-for-the-tokyo-olympics-not-to-be-put-off-and-follow-up-development-aquasky-83" },
  84: { en: "/news-detail/INDUSTRY/what-is-a-diaphragm-pressure-tank-aquasky-84" },
  85: { en: "/news-detail/INDUSTRY/why-the-iron-pressure-tank-does-not-get-rusty-and-pollute-the-water-inside-the-tank-aquasky-85" },
  86: { en: "/news-detail/INDUSTRY/what-psi-should-the-pressure-tank-be-aquasky-86" },
  87: { en: "/news-detail/INDUSTRY/the-relationship-between-pressure-controller-and-pump-and-barrel-87" },
  88: { en: "/news-detail/INDUSTRY/2022-happy-new-year-aquasky-88" },
  89: { en: "/news-detail/INDUSTRY/is-it-better-to-have-a-larger-pressure-tank-aquasky-89" },
  90: { en: "/news-detail/EXHIBITIONS/the-2022-ahr-expo-will-take-place-on-jan-31-feb-2-2022-in-las-vegas-aquasky-90" },
  91: { en: "/news-detail/INDUSTRY/hydraulic-head-of-the-pump-and-the-relative-relationship-between-water-pressure-and-water-volumeaquasky-91" },
  92: { en: "/news-detail/INDUSTRY/happy-chinese-new-year-aquasky-92" },
  93: { en: "/news-detail/INDUSTRY/about-panama-canal-infrastructure-upgrade-aquasky-93" },
  94: { en: "/news-detail/INDUSTRY/the-unresolved-port-congestion-in-the-usa-aquasky-94" },
  95: { en: "/news-detail/INDUSTRY/what-size-well-pump-do-you-need-aquasky-95" },
  96: { en: "/news-detail/INDUSTRY/what-are-pressure-tank-and-expansion-tank-aquasky-96" },
  97: { en: "/news-detail/INDUSTRY/what-are-the-types-of-pressure-vessel-tanks-aquasky-97" },
  98: { en: "/news-detail/INDUSTRY/covax-vaccine-platform-program-aquasky-98" },
  99: { en: "/news-detail/INDUSTRY/how-to-properly-adjust-your-pressure-switch-aquasky-99" },
  100: { en: "/news-detail/INDUSTRY/what-is-water-thermal-expansion-aquasky-100" },
  101: { en: "/news-detail/INDUSTRY/australias-covid-19-lifting-lockdowns-aquasky-101" },
  102: { en: "/news-detail/INDUSTRY/frequency-introduction-aquasky-102" },
  103: { en: "/news-detail/INDUSTRY/the-situation-in-the-uk-after-the-covid-19-lockdownaquasky-103" },
  104: { en: "/news-detail/INDUSTRY/is-a-bigger-water-pressure-tank-better-aquasky-104" },
  105: { en: "/news-detail/INDUSTRY/simple-principle-of-water-pumpaquasky-105" },
  106: { en: "/news-detail/INDUSTRY/afghan-regime-transfer-and-current-situation-aquasky-106" },
  107: { en: "/news-detail/INDUSTRY/instructions-of-entry-restrictions-for-foreigners-to-taiwanaquasky-107" },
  108: { en: "/news-detail/INDUSTRY/why-you-should-care-about-pressure-tank-problems-aquasky-108" },
  109: { en: "/news-detail/EXHIBITIONS/mce-mostra-convegno-expocomfort-2022-aquasky-109" },
  110: { en: "/news-detail/INDUSTRY/what-you-can-do-to-prevent-excessive-cycling-on-your-water-pumpaquasky-110" },
  111: { en: "/news-detail/INDUSTRY/what-is-the-principle-of-a-reverse-osmosis-tank-aquasky-111" },
  112: { en: "/news-detail/INDUSTRY/aquasky-has-passed-iso-90012015-annual-audit-aquasky-112" },
  113: { en: "/news-detail/INDUSTRY/summer-holiday-notice-aquasky-113" },
  114: { en: "/news-detail/INDUSTRY/aquasky-has-passed-the-singapore-psb-certification-aquasky-114" },
  115: { en: "/news-detail/INDUSTRY/what-is-pressure-tank-do-in-a-water-system-aquasky-115" },
  116: { en: "/news-detail/INDUSTRY/how-do-i-change-the-pressure-setting-of-my-well-booster-system-aquasky-116" },
  117: { en: "/news-detail/INDUSTRY/what-is-the-difference-between-a-relief-valve-and-a-safety-valve-aquasky-117" },
  118: { en: "/news-detail/INDUSTRY/about-green-policy-green-economy-development-aquasky-118" },
  119: { en: "/news-detail/INDUSTRY/how-can-i-increase-my-water-pressure-at-home-aquasky-119" },
  120: { en: "/news-detail/INDUSTRY/2022-european-american-heat-waves-120" },
  121: { en: "/news-detail/INDUSTRY/taiwan-set-to-ditch-quarantine-restrictions-for-arrivals-aquasky-121" },
  122: { en: "/news-detail/INDUSTRY/aquasky-has-passed-kc-annual-audit-aquasky-122" },
  123: { en: "/news-detail/INDUSTRY/aquasky-has-passed-peds-annual-audit-aquasky-123" },
  124: { en: "/news-detail/INDUSTRY/droughts-and-water-shortages-in-2022-aquasky-124" },
  125: { en: "/news-detail/INDUSTRY/introducing-butyl-rubber-aquasky-125" },
  126: { en: "/news-detail/INDUSTRY/what-is-a-pressure-switch-aquasky-126" },
  127: { en: "/news-detail/INDUSTRY/nitrogen-introduction-aquasky-127" },
  128: { en: "/news-detail/INDUSTRY/new-product-supremeplus-aquasky-128" },
  129: { en: "/news-detail/INDUSTRY/merry-christmas-and-happy-new-year-aquasky-129" },
  130: { en: "/news-detail/INDUSTRY/what-are-water-head-and-water-pressure-aquasky-130" },
  131: { en: "/news-detail/INDUSTRY/aquasky-2023-chinese-new-year-holiday-notice-aquasky-131" },
  132: { en: "/news-detail/INDUSTRY/carbon-neutral-vs-net-zero-aquasky-132" },
  133: { en: "/news-detail/INDUSTRY/what-is-a-pressure-switch-aquasky-133" },
  134: { en: "/news-detail/EXHIBITIONS/ish-frankfurt-2023-aquasky-134" },
  135: { en: "/news-detail/INDUSTRY/diaphragm-pressure-tank-introduction-aquasky-135" },
  136: { en: "/news-detail/INDUSTRY/what-is-the-difference-between-steel-and-stainless-steel-aquasky-136" },
  137: { en: "/news-detail/INDUSTRY/about-diaphragm-pressure-tank-aquasky-137" },
  138: { en: "/news-detail/INDUSTRY/what-is-the-difference-between-bladder-pressure-tanks-and-diaphragm-pressure-tanks-aquasky-138" },
  139: { en: "/news-detail/INDUSTRY/about-thermal-expansion-tanks-aquasky-139" },
  140: { en: "/news-detail/INDUSTRY/carbon-neutrality-giving-sustainable-development-green-wing-aquasky-140" },
  141: { en: "/news-detail/INDUSTRY/how-to-choose-the-right-size-pressure-tank-for-your-well-system-aquasky-141" },
  142: { en: "/news-detail/INDUSTRY/about-the-diaphragm-tank-aquasky-142" },
  143: { en: "/news-detail/INDUSTRY/ensuring-clean-and-potable-water-nsf-certified-pressure-tanks-aquasky-143", zh: "/news-detail/INDUSTRY/aquasky-143", ar: "/news-detail/INDUSTRY/aquasky-143" },
  144: { en: "/news-detail/INDUSTRY/enhancing-water-flow-efficiency-the-key-role-of-pressure-tanks-aquasky-144", zh: "/news-detail/INDUSTRY/aquasky-144", ar: "/news-detail/INDUSTRY/aquasky-144" },
  145: { en: "/news-detail/INDUSTRY/high-pressure-pressure-tanks-mega-plus-16-bar-ensuring-reliable-water-supply-for-high-rise-buildings-145", zh: "/news-detail/INDUSTRY/aquasky-145", ar: "/news-detail/INDUSTRY/aquasky-145" },
  146: { en: "/news-detail/INDUSTRY/aquasky-pumplus-series-certified-by-nsfansi-372-drinking-water-system-components-lead-contentaquasky-146", zh: "/news-detail/INDUSTRY/aquasky-146", ar: "/news-detail/INDUSTRY/aquasky-146" },
  147: { en: "/news-detail/INDUSTRY/aquasky-attains-iso-14064-12018-verification-report-opinion-for-greenhouse-gas-emissions-an-essential-move-towards-sustainable-operation-aquasky-147", zh: "/news-detail/INDUSTRY/mega-plus-16-baraquasky-147", ar: "/news-detail/INDUSTRY/aquasky-147" },
  148: { en: "/news-detail/INDUSTRY/troubleshooting-and-maintenance-of-ro-storage-tanks-ensuring-optimal-water-filtration-efficiency-aquasky-148", zh: "/news-detail/INDUSTRY/nsfansi-372-aquasky-148", ar: "/news-detail/INDUSTRY/aquasky-pumplus-nsfansi-372-aquasky-148" },
  149: { en: "/news-detail/INDUSTRY/merry-christmas-and-happy-new-year-2024-aquasky-149", zh: "/news-detail/INDUSTRY/roaquasky-149", ar: "/news-detail/INDUSTRY/aquasky-149" },
  150: { en: "/news-detail/INDUSTRY/hydronic-heating-excellence-elevate-your-home-comfort-with-hydro-plus-tanks-aquasky-150", zh: "/news-detail/INDUSTRY/iso-14064-12018-aquasky-150", ar: "/news-detail/INDUSTRY/aquasky-150" },
  151: { en: "/news-detail/INDUSTRY/aquasky-pressure-tank-40l-design-change-notice-aquasky-151", zh: "/news-detail/INDUSTRY/aquasky-151", ar: "/news-detail/INDUSTRY/aquasky-iso-14064-12018-aquasky-151" },
  152: { en: "/news-detail/INDUSTRY/balancing-profit-and-purpose-the-role-of-esg-in-modern-businesses-aquasky-152", zh: "/news-detail/INDUSTRY/nsf-aquasky-152", ar: "/news-detail/INDUSTRY/aquasky-152" },
  153: { en: "/news-detail/INDUSTRY/happy-year-of-the-dragon-aquasky-153", zh: "/news-detail/INDUSTRY/2024-aquasky-153", ar: "/news-detail/INDUSTRY/aquasky-153" },
  154: { en: "/news-detail/INDUSTRY/agriculture-utilizing-pressure-tanks-for-irrigation-and-water-storage-aquasky-154", zh: "/news-detail/INDUSTRY/hydro-plus-aquasky-154", ar: "/news-detail/INDUSTRY/aquasky-154" },
  155: { en: "/news-detail/INDUSTRY/enhancing-mining-operations-with-mega-plus-high-pressure-pressure-tanks-aquasky-155", zh: "/news-detail/INDUSTRY/apt-40-aquasky-155", ar: "/news-detail/INDUSTRY/aquasky-155" },
  156: { en: "/news-detail/INDUSTRY/why-sustainability-matters-now-more-than-ever-aquaskys-role-aquasky-156", zh: "/news-detail/INDUSTRY/esg-aquasky-156", ar: "/news-detail/INDUSTRY/ped-aquasky-156" },
  157: { en: "/news-detail/INDUSTRY/introduction-to-the-pumplus-well-tank-aquasky-157", zh: "/news-detail/INDUSTRY/aquasky-157", ar: "/news-detail/INDUSTRY/2024-aquasky-157" },
  158: { en: "/news-detail/INDUSTRY/eu-carbon-border-adjustment-mechanism-cbam-aquasky-158", zh: "/news-detail/INDUSTRY/aquasky-158", ar: "/news-detail/INDUSTRY/hydro-plus-aquasky-158" },
  159: { zh: "/news-detail/INDUSTRY/mega-plus-aquasky-159", ar: "/news-detail/INDUSTRY/aquasky-40-aquasky-159" },
  160: { en: "/news-detail/INDUSTRY/us-climate-policy-clean-competition-act-ccaaquasky-160", zh: "/news-detail/INDUSTRY/aquasky-160", ar: "/news-detail/INDUSTRY/aquasky-160" },
  161: { en: "/news-detail/INDUSTRY/mega-plus-16-bar-pressure-tanks-revolutionizing-water-management-across-industriesaquasky-161", zh: "/news-detail/INDUSTRY/pumplus-aquasky-161", ar: "/news-detail/INDUSTRY/esg-161" },
  162: { zh: "/news-detail/INDUSTRY/cbam-aquasky-162", ar: "/news-detail/INDUSTRY/aquasky-162" },
  163: { en: "/news-detail/INDUSTRY/thermal-plus-tanks-safeguarding-your-hot-water-system-aquasky-163", zh: "/news-detail/INDUSTRY/ccaaquasky-163", ar: "/news-detail/INDUSTRY/aquaksy-163" },
  164: { en: "/news-detail/INDUSTRY/why-sea-freight-is-increasing-in-mid-of-2024-aquasky-164", zh: "/news-detail/INDUSTRY/mega-plus-16-bar-aquasky-164", ar: "/news-detail/INDUSTRY/aquasky-164" },
  165: { en: "/news-detail/INDUSTRY/the-importance-of-esg-for-the-future-of-businesses-aquasky-as-a-model-for-esg-standards-aquasky-165", zh: "/news-detail/INDUSTRY/thermal-plus-aquasky-165", ar: "/news-detail/INDUSTRY/aquasky-165" },
  166: { en: "/news-detail/INDUSTRY/data-center-cooling-solutions-aquaskys-lqcolplus-expansion-tanks-in-liquid-cooling-systems-aquasky-166", zh: "/news-detail/INDUSTRY/2024-aquasky-166", ar: "/news-detail/INDUSTRY/nsf-aquasky-166" },
  167: { en: "/news-detail/INDUSTRY/exploring-solar-heating-systemsaquasky-167", zh: "/news-detail/INDUSTRY/esgesg-aquasky-167", ar: "/news-detail/INDUSTRY/-167" },
  168: { en: "/news-detail/INDUSTRY/differences-between-solar-expansion-tank-and-hydronic-heating-tankaquasky-168", zh: "/news-detail/INDUSTRY/lqcolplus-aquasky-168", ar: "/news-detail/INDUSTRY/mega-plus-aquasky-168" },
  169: { en: "/news-detail/INDUSTRY/merry-christmas-and-happy-new-year-2025-aquasky-169", zh: "/news-detail/INDUSTRY/aquasky-169", ar: "/news-detail/INDUSTRY/mega-plus-16-aquasky-169" },
  170: { en: "/news-detail/INDUSTRY/introducing-polypropylene-pp-aquasky-170", zh: "/news-detail/INDUSTRY/aquasky-170", ar: "/news-detail/INDUSTRY/aquasky-170" },
  171: { en: "/news-detail/INDUSTRY/happy-year-of-the-snake-2025-aquasky-171", zh: "/news-detail/INDUSTRY/2025-aquasky-171", ar: "/news-detail/INDUSTRY/ro-171" },
  172: { en: "/news-detail/INDUSTRY/aquasky-successfully-completes-iso-90012015-annual-audit-in-2024-aquasky-172", zh: "/news-detail/INDUSTRY/pp-aquasky-172", ar: "/news-detail/INDUSTRY/aquasky-172" },
  173: { en: "/news-detail/INDUSTRY/introduction-to-liquid-cold-system-expansion-tank-lqcol-plus-aquasky-173", zh: "/news-detail/INDUSTRY/2025-aquasky-173", ar: "/news-detail/INDUSTRY/pumplus-aquasky-173" },
  174: { en: "/news-detail/INDUSTRY/kaohsiung-water-outage-why-water-storage-system-is-essential-174", zh: "/news-detail/INDUSTRY/2024iso-90012015-aquasky-174", ar: "/news-detail/INDUSTRY/cbam-174" },
  175: { en: "/news-detail/EXHIBITIONS/ish-frankfurt-2025-solutions-for-a-sustainable-future-aquasky-175", zh: "/news-detail/INDUSTRY/lqcol-plus-aquasky-175", ar: "/news-detail/INDUSTRY/ccaaquasky-175" },
  176: { en: "/news-detail/INDUSTRY/introduction-to-premium-plus-series-tank-of-aquasky-aquasky-176", zh: "/news-detail/INDUSTRY/aquasky-176", ar: "/news-detail/INDUSTRY/mega-plus-16-bar-176" },
  177: { en: "/news-detail/INDUSTRY/trumps-2025-tariff-policy-what-it-means-for-global-trade-aquasky-177", zh: "/news-detail/EXHIBITIONS/2025ish-aquasky-177", ar: "/news-detail/INDUSTRY/thermal-plus-177" },
  178: { en: "/news-detail/INDUSTRY/asia-sees-new-covid-19-wave-rising-cases-in-hong-kong-singapore-china-and-thailand-aquasky-178", zh: "/news-detail/INDUSTRY/premium-plus-aquasky-178", ar: "/news-detail/INDUSTRY/2024-aquasky-178" },
  179: { en: "/news-detail/INDUSTRY/surge-of-the-taiwanese-dollar-in-may-and-june-2025-aquasky-179", zh: "/news-detail/INDUSTRY/2025-aquasky-179", ar: "/news-detail/INDUSTRY/esg-aquasky-esg-179" },
  180: { en: "/news-detail/INDUSTRY/summer-holiday-notice-2025aquasky-180", zh: "/news-detail/INDUSTRY/covid-19-aquasky-180", ar: "/news-detail/INDUSTRY/lqcolplus-aquasky-180" },
  181: { en: "/news-detail/INDUSTRY/aquasky-container-lands-on-gujarat-beach-india-an-unplanned-demonstration-of-durability-aquasky-181", zh: "/news-detail/INDUSTRY/202556aquasky-181", ar: "/news-detail/INDUSTRY/-181" },
  182: { en: "/news-detail/INDUSTRY/watermark-certification-now-upgraded-to-watermark-lead-free-lf-australia-new-zealand-aquasky-182", zh: "/news-detail/INDUSTRY/2025-aquasky-182", ar: "/news-detail/INDUSTRY/-182" },
  183: { en: "/news-detail/INDUSTRY/merry-christmas-and-happy-new-year-2026aquasky-183", zh: "/news-detail/INDUSTRY/aquasky-183", ar: "/news-detail/INDUSTRY/2025-aquasky-183" },
  184: { en: "/news-detail/INDUSTRY/successful-renewal-of-acs-certification-attestation-de-conformit-sanitaire-ensuring-continued-compliance-in-france-aquasky-184", zh: "/news-detail/INDUSTRY/watermark-watermark-lf-aquasky-184", ar: "/news-detail/INDUSTRY/pp-aquasky-184" },
  185: { en: "/news-detail/INDUSTRY/aquasky-honored-with-the-24th-taichung-golden-hand-awardaquasky-185", zh: "/news-detail/INDUSTRY/2026-aquasky-185", ar: "/news-detail/INDUSTRY/2025-185" },
  186: { en: "/news-detail/INDUSTRY/welcoming-2026-happy-new-year-and-the-year-of-the-horse-aquasky-186", zh: "/news-detail/INDUSTRY/acs-attestation-de-conformit-sanitaireaquasky-186", ar: "/news-detail/INDUSTRY/aquasky-iso-90012015-2024-aquasky-186" },
  187: { zh: "/news-detail/INDUSTRY/24-aquasky-187", ar: "/news-detail/INDUSTRY/lqcol-plus-aquasky-187" },
  188: { zh: "/news-detail/INDUSTRY/2026-aquasky-188", ar: "/news-detail/INDUSTRY/-188" },
  189: { zh: "/news-detail/INDUSTRY/giga-plus-25-bar-aquasky-189", ar: "/news-detail/EXHIBITIONS/ish-2025-189" },
  190: { ar: "/news-detail/INDUSTRY/premium-plus-aquasky-190" },
  191: { ar: "/news-detail/INDUSTRY/2025-191" },
  192: { ar: "/news-detail/INDUSTRY/19-192" },
  193: { ar: "/news-detail/INDUSTRY/2025-aquasky-193" },
  194: { ar: "/news-detail/INDUSTRY/2025-aquasky-194" },
  195: { ar: "/news-detail/INDUSTRY/aquasky-195" },
  196: { ar: "/news-detail/INDUSTRY/watermark-watermark-lf-aquasky-196" },
  197: { ar: "/news-detail/INDUSTRY/2026-aquasky-197" },
  198: { ar: "/news-detail/INDUSTRY/acs-aquasky-198" },
  199: { ar: "/news-detail/INDUSTRY/aquasky-199" },
  200: { ar: "/news-detail/INDUSTRY/2026-200" },
  201: { ar: "/news-detail/INDUSTRY/25-giga-plusaquasky-201" },
  },

  // videos-detail.php?sid=N → { lang: 新路徑 }（zh/es/fr/ru/ar slug 結尾是 sid；en 以同名影片對應）
  videosFallback: '/videos',
  videosBySid: {
  5: { en: "/videos-detail/AQUASKYAQUASKY-Enterprise-Corp-pump-tank-pressure-tankRO-tank-water-storage-tank", zh: "/videos-detail/aquaskyaquasky-enterprise-corp-pump-tank-pressure-tankro-tank-water-storage-tank-5", es: "/videos-detail/aquaskyaquasky-enterprise-corp-pump-tank-pressure-tankro-tank-water-storage-tank-5", fr: "/videos-detail/aquaskyaquasky-enterprise-corp-pump-tank-pressure-tankro-tank-water-storage-tank-5", ru: "/videos-detail/aquaskyaquasky-enterprise-corp-pump-tank-pressure-tankro-tank-water-storage-tank-5", ar: "/videos-detail/aquaskyaquasky-enterprise-corp-pump-tank-pressure-tankro-tank-water-storage-tank-5" },
  6: { en: "/videos-detail/AQUASKYAQUASKY-Enterprise-Corp-NSF-Tank-Reserve-Osmosis-Tank-Thermal-Expansion-Tank", zh: "/videos-detail/aquaskyaquasky-enterprise-corp-nsf-tank-reserve-osmosis-tank-thermal-expansion-tank-6", es: "/videos-detail/aquaskyaquasky-enterprise-corp-nsf-tank-reserve-osmosis-tank-thermal-expansion-tank-6", fr: "/videos-detail/aquaskyaquasky-enterprise-corp-nsf-tank-reserve-osmosis-tank-thermal-expansion-tank-6", ru: "/videos-detail/aquaskyaquasky-enterprise-corp-nsf-tank-reserve-osmosis-tank-thermal-expansion-tank-6", ar: "/videos-detail/aquaskyaquasky-enterprise-corp-nsf-tank-reserve-osmosis-tank-thermal-expansion-tank-6" },
  7: { en: "/videos-detail/ROT-4-installation-pressure-tank-ro-tank-pumplus-Aquasky", zh: "/videos-detail/rot-4-installationpressure-tank-ro-tank-pumplusaquasky-7", es: "/videos-detail/rot-4-installationpressure-tank-ro-tank-pumplusaquasky-7", fr: "/videos-detail/rot-4-installationpressure-tank-ro-tank-pumplusaquasky-7", ru: "/videos-detail/rot-4-installationpressure-tank-ro-tank-pumplusaquasky-7", ar: "/videos-detail/rot-4-installationpressure-tank-ro-tank-pumplusaquasky-7" },
  8: { en: "/videos-detail/ROT-4-Unboxing-ReviewPressure-tank-RO-Tank-ROPlus-Aquasky", zh: "/videos-detail/rot-4-unboxing-reviewpressure-tank-ro-tank-roplusaquasky-8", es: "/videos-detail/rot-4-unboxing-reviewpressure-tank-ro-tank-roplusaquasky-8", fr: "/videos-detail/rot-4-unboxing-reviewpressure-tank-ro-tank-roplusaquasky-8", ru: "/videos-detail/rot-4-unboxing-reviewpressure-tank-ro-tank-roplusaquasky-8", ar: "/videos-detail/rot-4-unboxing-reviewpressure-tank-ro-tank-roplusaquasky-8" },
  9: { en: "/videos-detail/Aquasky-Painting-Quality-InspectionRO-Tank-Pressure-Tank-PUMPLUS", zh: "/videos-detail/aquasky-painting-quality-inspectionro-tank-pressure-tank-pumplus-9", es: "/videos-detail/aquasky-painting-quality-inspectionro-tank-pressure-tank-pumplus-9", fr: "/videos-detail/aquasky-painting-quality-inspectionro-tank-pressure-tank-pumplus-9", ru: "/videos-detail/aquasky-painting-quality-inspectionro-tank-pressure-tank-pumplus-9", ar: "/videos-detail/aquasky-painting-quality-inspectionro-tank-pressure-tank-pumplus-9" },
  10: { en: "/videos-detail/Multiple-Color-SelectionsRo-Tank-Pressure-Tank-ROPLUS-Aquasky", zh: "/videos-detail/multiple-color-selectionsro-tank-pressure-tank-roplusaquasky-10", es: "/videos-detail/multiple-color-selectionsro-tank-pressure-tank-roplusaquasky-10", fr: "/videos-detail/multiple-color-selectionsro-tank-pressure-tank-roplusaquasky-10", ru: "/videos-detail/multiple-color-selectionsro-tank-pressure-tank-roplusaquasky-10", ar: "/videos-detail/multiple-color-selectionsro-tank-pressure-tank-roplusaquasky-10" },
  11: { en: "/videos-detail/Aquasky-PumPlus-Seriespump-tank-pressure-tankRO-tank-water-storage-tank", zh: "/videos-detail/aquasky-pumplus-seriespump-tank-pressure-tankro-tank-water-storage-tank-11", es: "/videos-detail/aquasky-pumplus-seriespump-tank-pressure-tankro-tank-water-storage-tank-11", fr: "/videos-detail/aquasky-pumplus-seriespump-tank-pressure-tankro-tank-water-storage-tank-11", ru: "/videos-detail/aquasky-pumplus-seriespump-tank-pressure-tankro-tank-water-storage-tank-11", ar: "/videos-detail/aquasky-pumplus-seriespump-tank-pressure-tankro-tank-water-storage-tank-11" },
  12: { en: "/videos-detail/AQUASKYRo-plus-Pumplus-Thermal-Plus-Hydro-PlusPressure-Tank-RO-Tank", zh: "/videos-detail/aquaskyro-plus-pumplus-thermal-plus-hydro-pluspressure-tank-ro-tank-12", es: "/videos-detail/aquaskyro-plus-pumplus-thermal-plus-hydro-pluspressure-tank-ro-tank-12", fr: "/videos-detail/aquaskyro-plus-pumplus-thermal-plus-hydro-pluspressure-tank-ro-tank-12", ru: "/videos-detail/aquaskyro-plus-pumplus-thermal-plus-hydro-pluspressure-tank-ro-tank-12", ar: "/videos-detail/aquaskyro-plus-pumplus-thermal-plus-hydro-pluspressure-tank-ro-tank-12" },
  13: { en: "/videos-detail/N2-Filling-TestPressure-Tank-Pump-tank-Energy-Saving-Aquasky", zh: "/videos-detail/n2-filling-testpressure-tank-pump-tank-energy-savingaquasky-13", es: "/videos-detail/n2-filling-testpressure-tank-pump-tank-energy-savingaquasky-13", fr: "/videos-detail/n2-filling-testpressure-tank-pump-tank-energy-savingaquasky-13", ru: "/videos-detail/n2-filling-testpressure-tank-pump-tank-energy-savingaquasky-13", ar: "/videos-detail/n2-filling-testpressure-tank-pump-tank-energy-savingaquasky-13" },
  14: { en: "/videos-detail/ROT-4-Pressure-Tank-Standard-Reverse-Osmosis-TankWater-storage-tank-Aquasky", zh: "/videos-detail/rot-4-pressure-tank-standard-reverse-osmosis-tankwater-storage-tankaquasky-14", es: "/videos-detail/rot-4-pressure-tank-standard-reverse-osmosis-tankwater-storage-tankaquasky-14", fr: "/videos-detail/rot-4-pressure-tank-standard-reverse-osmosis-tankwater-storage-tankaquasky-14", ru: "/videos-detail/rot-4-pressure-tank-standard-reverse-osmosis-tankwater-storage-tankaquasky-14", ar: "/videos-detail/rot-4-pressure-tank-standard-reverse-osmosis-tankwater-storage-tankaquasky-14" },
  15: { en: "/videos-detail/Aquasky-online-selection-toolsPressure-Tank-Pumplus-Aquasky", zh: "/videos-detail/aquasky-online-selection-toolspressure-tank-pumplus-aquasky-15", es: "/videos-detail/aquasky-online-selection-toolspressure-tank-pumplus-aquasky-15", fr: "/videos-detail/aquasky-online-selection-toolspressure-tank-pumplus-aquasky-15", ru: "/videos-detail/aquasky-online-selection-toolspressure-tank-pumplus-aquasky-15", ar: "/videos-detail/aquasky-online-selection-toolspressure-tank-pumplus-aquasky-15" },
  },

  // 其餘 .php 兜底
  fallback: '/<lang>',
};

function normalizeLang(raw) {
  if (!raw) return null;
  const k = String(raw).trim().toLowerCase();
  const l = LANG_ALIASES[k] ?? k;
  return SUPPORTED_LANGS.includes(l) ? l : null;
}

function sidOf(url) {
  const s = url.searchParams.get('sid');
  return s && /^\d+$/.test(s.trim()) ? String(Number(s.trim())) : null;
}

/**
 * 舊站網址 → 新站路徑。
 * @param {URL} url 只看 pathname 與 searchParams，不管 host。
 * @returns {string|null} 新路徑（例如 '/en/LQCOL-PLUS'），或 null（不是舊網址／要讓它 404）。
 */
export function legacyRedirect(url) {
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { pathname = url.pathname; }
  const segments = pathname.split('/').filter(Boolean);

  // 語系：路徑第一段優先，其次 ?lang=，都沒有 → en
  let pathLang = null;
  if (segments.length && normalizeLang(segments[0])) pathLang = normalizeLang(segments.shift());
  const lang = pathLang ?? normalizeLang(url.searchParams.get('lang')) ?? DEFAULT_LANG;
  const T = redirectTable;

  if (segments.length === 0) return null; // "/"、"/en"：新站本來就有，不是舊網址

  // 沒有語系前綴的產品／配件明細 /products-det/<系列>/<型號> → /en/…（明細只有英文版）。
  // 2026-12-12：選型工具頁內嵌的 JSON 寫 "path":"/products-det/…"（前端點擊時才補 /en），
  // Googlebot 把這些字串當網址抓，GSC 出現一批 404；這裡統一 301 到 /en/ 版。
  if (!pathLang && segments.length >= 2 && ['products-det', 'accessories-det'].includes(segments[0].toLowerCase())) {
    return `/en/${segments[0].toLowerCase()}${url.pathname.slice(1 + segments[0].length)}`;
  }

  const last = segments[segments.length - 1];
  const isPhp = /\.php$/i.test(last);

  // ── 沒有 .php 的乾淨路徑 ───────────────────────────────────────
  if (!isPhp) {
    if (segments.length !== 1) return null;
    const canonical = T.pages[last.toLowerCase()];
    if (!canonical) return null;
    if (!pathLang) return `/${lang}${canonical}`; // /LQCOL-PLUS → /en/LQCOL-PLUS
    if (canonical !== `/${last}`) return `/${lang}${canonical}`; // /en/faq → /en/FAQ（大小寫修正）
    return null; // 已經是新站網址
  }

  // ── .php ──────────────────────────────────────────────────────
  if (segments.length !== 1) return `/${lang}`; // 子目錄裡的 .php（include/…）一律兜底
  const php = last.toLowerCase();
  const name = php.slice(0, -4);

  if (T.notFound.includes(php)) return null;
  if (php === 'index.php') return `/${lang}`;
  if (T.pages[name]) return `/${lang}${T.pages[name]}`;
  if (T.selectionTools.includes(php)) return `/${lang}${T.pages.sel_tools}`;
  if (php === 'sel_contact.php') return `/${lang}${T.pages.contact}`;

  const sid = sidOf(url);
  if (php === 'news-detail.php') {
    const hit = sid && T.newsBySid[sid]?.[lang];
    return `/${lang}${hit ?? T.newsFallback}`;
  }
  if (php === 'videos-detail.php') {
    const hit = sid && T.videosBySid[sid]?.[lang];
    return `/${lang}${hit ?? T.videosFallback}`;
  }
  if (php === 'products-det.php') {
    const hit = sid && T.productsBySid[sid];
    return `/en${hit ?? T.productsFallback}`;
  }
  if (php === 'accessories-det.php') return `/en${T.accessoriesDetFallback}`;
  if (php === 'certification_page.php') {
    const hit = sid && T.certificationBySid[sid];
    return `/${lang}${hit ?? T.certificationFallback}`;
  }

  return `/${lang}`; // 其餘 .php 兜底
}
