// Κρυπτογραφημένο «θησαυροφυλάκιο» μυστικών για τα backups του Στατιστικού Άτλαντα (02/12/2026).
//
// Το backup των 02:00 (backup_to_gdrive.py) ΔΕΝ βάζει πια ανοιχτά στο zip το .env και το workflow/secrets/.
// Αντί γι' αυτά βάζει το secrets.enc.json που φτιάχνει αυτό το script (AES-256-GCM, PBKDF2-SHA256 600.000 επαναλήψεις).
// Κλειδί: η φράση του DASHBOARD_PIN (περνά ΜΟΝΟ από τη μεταβλητή περιβάλλοντος ATLAS_VAULT_PASS, ποτέ ως όρισμα).
//
//   node workflow/secrets_vault.mjs seal <project_dir> <έξοδος.enc.json>
//   node workflow/secrets_vault.mjs open <αρχείο.enc.json> <φάκελος_προορισμού>
//
// Για επαναφορά χρησιμοποίησε το workflow/restore_secrets.py (ζητά τη φράση χωρίς να φαίνεται).
// Το «open» δεν αντικαθιστά ποτέ υπάρχοντα αρχεία: γράφει σε άδειο ή νέο φάκελο.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from "node:fs";
import { join, relative, dirname, sep } from "node:path";
import { randomBytes, pbkdf2Sync, createCipheriv, createDecipheriv } from "node:crypto";

const ITER = 600000;
const [, , cmd, a, b] = process.argv;
const pass = process.env.ATLAS_VAULT_PASS;
if (!pass) { console.error("Λείπει η φράση (ATLAS_VAULT_PASS)."); process.exit(2); }

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p)); else out.push(p);
  }
  return out;
}

if (cmd === "seal") {
  const root = a, outFile = b;
  const files = readdirSync(root).filter((n) => /^\.env(\..+)?$/.test(n)).map((n) => join(root, n));
  const sec = join(root, "workflow", "secrets");
  if (existsSync(sec)) files.push(...walk(sec));
  const bundle = {};
  for (const f of files) bundle[relative(root, f).split(sep).join("/")] = readFileSync(f).toString("base64");
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = pbkdf2Sync(pass, salt, ITER, 32, "sha256");
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(bundle), "utf8"), c.final(), c.getAuthTag()]);
  writeFileSync(outFile, JSON.stringify({
    v: 1, enc: "AES-256-GCM", kdf: "PBKDF2-SHA256", iter: ITER,
    salt: salt.toString("base64"), iv: iv.toString("base64"), data: ct.toString("base64"),
    files: Object.keys(bundle), created: new Date().toISOString(),
    note: "Επαναφορά: python workflow/restore_secrets.py <αυτό το αρχείο>. Κλειδί: η φράση του DASHBOARD_PIN.",
  }, null, 1));
  console.log(`OK: ${Object.keys(bundle).length} αρχεία μυστικών κρυπτογραφήθηκαν.`);
} else if (cmd === "open") {
  const enc = JSON.parse(readFileSync(a, "utf8"));
  const raw = Buffer.from(enc.data, "base64");
  const key = pbkdf2Sync(pass, Buffer.from(enc.salt, "base64"), enc.iter, 32, "sha256");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(enc.iv, "base64"));
  d.setAuthTag(raw.subarray(raw.length - 16));
  let bundle;
  try { bundle = JSON.parse(Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString("utf8")); }
  catch { console.error("Λάθος φράση ή κατεστραμμένο αρχείο."); process.exit(3); }
  for (const [rel, data] of Object.entries(bundle)) {
    const dest = join(b, ...rel.split("/"));
    if (existsSync(dest)) { console.error(`Υπάρχει ήδη, δεν αντικαθίσταται: ${dest}`); process.exit(4); }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, Buffer.from(data, "base64"));
  }
  console.log(`OK: ${Object.keys(bundle).length} αρχεία επαναφέρθηκαν στο ${b}`);
} else {
  console.error("Χρήση: seal <project_dir> <out.enc.json> | open <in.enc.json> <dest_dir>");
  process.exit(1);
}
