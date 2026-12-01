// Γράφει έτοιμο SVG του χάρτη (γειτονικές χώρες + 52 περιφερειακές ενότητες, ουδέτερο χρώμα)
// μέσα στο xartis/index.html, ανάμεσα στα σχόλια <!-- xartis-placeholder --> … <!-- /xartis-placeholder -->.
// Έτσι το σχήμα της Ελλάδας φαίνεται με το HTML, πριν φορτώσουν JS και δεδομένα.
// Το setupMap() το κρατά από πάνω μέχρι το πρώτο render(), που το αφαιρεί.
//
// Ξανατρέξε το μόνο αν αλλάξει το data/geo/greece.topo.json ή η προβολή στο setupMap():
//   node workflow/build_xartis_placeholder.mjs
// Χρησιμοποιεί τα ίδια vendor αρχεία με τη σελίδα, χωρίς npm.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "xartis");
const ctx = vm.createContext({});
vm.runInContext(readFileSync(join(root, "vendor/d3.xartis.min.js"), "utf8"), ctx);
vm.runInContext(readFileSync(join(root, "vendor/topojson-client.min.js"), "utf8"), ctx);
const { d3, topojson } = ctx;

const W = 1000, H = 900; // ίδια με το index.html
const topo = JSON.parse(readFileSync(join(root, "data/geo/greece.topo.json"), "utf8"));
const greece = topojson.feature(topo, topo.objects.nuts3);
const projection = d3.geoTransverseMercator().rotate([-24, 0]).fitExtent([[14, 14], [W - 14, H - 14]], greece);
const path = d3.geoPath(projection).digits(0);

const land = topojson.feature(topo, topo.objects.land).features.map((f) => path(f)).join("");
const regions = path(topojson.merge(topo, topo.objects.nuts3.geometries));
const borders = path(topojson.mesh(topo, topo.objects.nuts3, (a, b) => a !== b));

const svg =
  `<!-- xartis-placeholder --><g class="placeholder" aria-hidden="true">` +
  `<path class="land" d="${land}"/>` +
  `<path class="ph-region" d="${regions}"/>` +
  `<path class="ph-borders" d="${borders}"/>` +
  `</g><!-- /xartis-placeholder -->`;

const file = join(root, "index.html");
const html = readFileSync(file, "utf8");
const re = /<!-- xartis-placeholder -->[\s\S]*?<!-- \/xartis-placeholder -->/;
if (!re.test(html)) throw new Error("Λείπουν τα σχόλια xartis-placeholder μέσα στο <svg id=\"map\">");
writeFileSync(file, html.replace(re, svg));
console.log(`OK: placeholder ${(svg.length / 1024).toFixed(1)} KB στο xartis/index.html`);
