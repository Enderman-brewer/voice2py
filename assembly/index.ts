// voice2py engine. Speech text in -> editor commands out (via host.emit). No GUI, no I/O, no mic.
// Editor protocol (offsets are UTF-16 units):
//  ADD off,s   insert s at off; caret ends after it     REM a,b     delete [a,b)
//  REP a,b,s   replace [a,b) with s                      CUR off     move caret
//  SEL a,b     select [a,b)                              UND         undo last group
//  BEG         start of an undoable group (checkpoint)   PRV s       provisional text of the in-flight line
//  NOTE s      human-readable message
@external("host", "emit")
declare function emit(op: i32, a: i32, b: i32, s: string): void;
const ADD: i32 = 1, REM: i32 = 2, REP: i32 = 3, CUR: i32 = 4, SEL: i32 = 5, UND: i32 = 6, PRV: i32 = 7, BEG: i32 = 8, NOTE: i32 = 9;
const NAME: i32 = 0, KWD: i32 = 1, NUM: i32 = 2, STR: i32 = 3, OPR: i32 = 4, PUN: i32 = 5, CMT: i32 = 6, CST: i32 = 7, MRK: i32 = 8;

const KW = "and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield";
const BLOCK = "if|elif|else|for|while|try|except|finally|with|def|class|async";
const BUILT = "print|len|str|int|float|sum|max|min|abs|sorted|range|list|dict|set|tuple|open|isinstance|enumerate|zip|map|filter|any|all|round|type|bool|reversed|repr|input|iter|next|bytes";
const MODS = "os|sys|re|json|math|time|random|subprocess|pathlib|datetime|collections|itertools|functools|typing|logging|argparse|shutil|csv|socket|threading|asyncio|numpy|pandas|self|cls";
const METH = "append|extend|items|keys|values|join|split|strip|format|system|read|write|get|pop|update|sort|lower|upper|replace|startswith|endswith|exists|listdir|getcwd|environ|path|argv|exit|run|loads|dumps|sqrt|sleep|choice|randint|now|readlines|insert|remove|index|count|copy|clear";
const SHELL = "sudo|rm|ls|cat|grep|chmod|chown|curl|wget|bash|sh|git|pip|apt|cd|mkdir|kill|echo|mv|cp|tar|ssh|docker|python|npm|touch|find|ping|dd";
const FLAGS = "rf|fr|la|al|lh|rn|xvf|czf|xzf|aux|ef|rv";
const ONE_A = "zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen".split("|");
const TEN_A = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety".split("|");
// phrase table: key=<kind><text>. Q open-quote E close-quote P punct O operator C constant K keyword M comment T params R returns X extends S casing D filler
const TBL = "double quote=Q\"§single quote=Q'§quote=Q\"§end quote=E§close quote=E§unquote=E§" +
  "open bracket=P(§open paren=P(§open parenthesis=P(§left paren=P(§bracket=P(§close bracket=P)§close paren=P)§close parenthesis=P)§right paren=P)§" +
  "open square bracket=P[§open square=P[§close square bracket=P]§close square=P]§open brace=P{§open curly=P{§close brace=P}§close curly=P}§" +
  "comma=P,§colon=P:§dot=P.§semicolon=P;§" +
  "equals equals=O==§double equals=O==§is equal to=O==§not equals=O!=§not equal to=O!=§bang equals=O!=§greater than or equal to=O>=§less than or equal to=O<=§greater than=O>§less than=O<§" +
  "plus equals=O+=§minus equals=O-=§times equals=O*=§equals=O=§equal=O=§assign=O=§plus=O+§minus=O-§dash=O-§times=O*§star=O*§multiplied by=O*§double star=O**§to the power of=O**§" +
  "floor divide=O//§double slash=O//§divided by=O/§slash=O/§over=O/§modulo=O%§mod=O%§percent=O%§arrow=O->§at sign=O@§ampersand=O&§pipe=O|§caret=O^§tilde=O~§walrus=O:=§" +
  "is not=Kis not§not in=Knot in§else if=Kelif§define function=Kdef§define=Kdef§none=CNone§null=CNone§true=CTrue§false=CFalse§" +
     "comment=M§hash=M§hashtag=M§takes=T§taking=T§that takes=T§with arguments=T§with parameters=T§accepting=T§returns=R§returning=R§extends=X§inherits from=X§inherits=X§subclass of=X§" +
  "each=D§camel case=S1§snake case=S0§pascal case=S2§all caps=S3§constant case=S3§upper case=S3";
const PH = new Map<string, string>(); let maxPh: i32 = 1;
const VOC = new Map<string, string>();
{ const rows = TBL.split("§");
  for (let i = 0; i < rows.length; i++) { const e = rows[i].indexOf("="); const k = rows[i].slice(0, e);
    PH.set(k, rows[i].slice(e + 1)); const c = k.split(" ").length; if (c > maxPh) maxPh = c; } }

function has(list: string, w: string): bool { return ("|" + list + "|").includes("|" + w + "|"); }
function isAlpha(c: i32): bool { return (c >= 65 && c <= 90) || (c >= 97 && c <= 122); }
function isDig(c: i32): bool { return c >= 48 && c <= 57; }
function isWc(c: i32): bool { return isAlpha(c) || isDig(c) || c == 95; }
function cap(w: string): string { return w.length > 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w; }
function norm(s: string): string { let o = ""; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (isAlpha(c) || isDig(c)) o += s.charAt(i).toLowerCase(); } return o; }
function lowers(a: string[]): string[] { const o: string[] = []; for (let i = 0; i < a.length; i++) o.push(a[i].toLowerCase()); return o; }
function fmt(p: string[], st: i32): string {
  let s = "";
  for (let i = 0; i < p.length; i++) {
    const w = p[i];
    if (st == 0) s += (i > 0 ? "_" : "") + w; else if (st == 1) s += i == 0 ? w : cap(w);
    else if (st == 2) s += cap(w); else s += (i > 0 ? "_" : "") + w.toUpperCase();
  }
  return s;
}

class Tok { k: i32; s: string; w: string = ""; known: bool = false; constructor(k: i32, s: string) { this.k = k; this.s = s; } }

// vocabulary = Python builtins/stdlib + identifiers already in the document (outside strings/comments)
function refreshVocab(): void {
  VOC.clear();
  const a = (BUILT + "|" + MODS + "|" + METH).split("|");
  for (let i = 0; i < a.length; i++) VOC.set(norm(a[i]), a[i]);
  let i = 0; const n = buf.length; let q = 0;
  while (i < n) {
    const c = buf.charCodeAt(i);
    if (q != 0) { if (c == q) q = 0; i++; }
    else if (c == 34 || c == 39) { q = c; i++; }
    else if (c == 35) { while (i < n && buf.charCodeAt(i) != 10) i++; }
    else if (isAlpha(c) || c == 95) { let j = i; while (j < n && isWc(buf.charCodeAt(j))) j++; const id = buf.slice(i, j); if (!has(KW, id)) VOC.set(norm(id), id); i = j; }
    else if (isDig(c)) { while (i < n && isWc(buf.charCodeAt(i))) i++; }
    else i++;
  }
}

let MV = "";
function matchAt(lw: string[], j: i32): i32 {
  const n = lw.length;
  for (let k = min(maxPh, n - j); k >= 1; k--) {
    let key = lw[j]; for (let t = 1; t < k; t++) key += " " + lw[j + t];
    if (PH.has(key)) { MV = PH.get(key); return k; }
  }
  return 0;
}
let NV = "";
function numAt(lw: string[], j: i32): i32 {
  const n = lw.length; const w = lw[j];
  if (w.length > 0 && isDig(w.charCodeAt(0))) { NV = w; return 1; }
  let k = j; let ip = ""; const o = ONE_A.indexOf(w);
  if (o >= 0 && o <= 9 && j + 1 < n && ONE_A.indexOf(lw[j + 1]) >= 0 && ONE_A.indexOf(lw[j + 1]) <= 9) {
    while (k < n) { const d = ONE_A.indexOf(lw[k]); if (d < 0 || d > 9) break; ip += d.toString(); k++; }
  } else {
    let total = 0; let cu = 0; let got = false;
    while (k < n) {
      const x = lw[k]; const v = ONE_A.indexOf(x); const t = TEN_A.indexOf(x);
      if (v >= 0) cu += v; else if (t >= 0) cu += (t + 2) * 10;
      else if (x == "hundred") cu = (cu == 0 ? 1 : cu) * 100;
      else if (x == "thousand") { total += (cu == 0 ? 1 : cu) * 1000; cu = 0; }
      else if (x == "million") { total += (cu == 0 ? 1 : cu) * 1000000; cu = 0; }
      else if (x == "and" && got && (cu >= 100 || total > 0) && k + 1 < n && (ONE_A.indexOf(lw[k + 1]) >= 0 || TEN_A.indexOf(lw[k + 1]) >= 0)) { k++; continue; }
      else break;
      got = true; k++;
    }
    if (!got) return 0;
    ip = (total + cu).toString();
  }
  if (k + 1 < n && lw[k] == "point") {
    const d0 = ONE_A.indexOf(lw[k + 1]);
    if (d0 >= 0 && d0 <= 9) { ip += "."; k++; while (k < n) { const d = ONE_A.indexOf(lw[k]); if (d < 0 || d > 9) break; ip += d.toString(); k++; } }
  }
  NV = ip; return k - j;
}

let SV = "";
// reads a string literal starting at j (opening phrase length m); sets SV, returns index after it
function readStr(lw: string[], rw: string[], j: i32, m: i32, qc: string): i32 {
  const n = lw.length; const bare = lw[j] == "quote" && m == 1;
  let k = j + m; let body = ""; let glue = true; let shell = false; let first = true; let pcmd = false;
  while (k < n) {
    const mm = matchAt(lw, k); const kind = mm > 0 ? MV.charAt(0) : "";
    if (kind == "E") { k += mm; break; }
    if (kind == "Q") {
      const bq = lw[k] == "quote" && mm == 1;
      if (bare) { if (bq) { k += 1; break; } }
      else if (!bq && MV.slice(1) == qc) { k += mm; break; }
      else if (bq) { k += 1; continue; }              // a bare "quote" inside a string is just a pause
      body += MV.slice(1); glue = false; k += mm; continue;
    }
    const w = lw[k]; const rw0 = rw[k]; k++;
    if (first) { shell = has(SHELL, w) || w == "slash"; first = false; }
    if (w == "slash") { if (shell && pcmd && body.length > 0) { if (!glue) body += " "; } body += "/"; glue = true; pcmd = false; continue; }
    if (w == "dot") { body += "."; glue = true; continue; }
    if (w == "underscore") { body += "_"; glue = true; continue; }
    if (w == "colon") { body += ":"; glue = false; continue; }
    if (w == "dash") { if (!glue) body += " "; body += "-"; glue = true; pcmd = shell; continue; }
    let t = rw0; let flag = false;
    if (shell && pcmd && has(FLAGS, w)) { t = "-" + w; flag = true; }
    if (!glue) body += " ";
    body += t; glue = false;
    pcmd = shell && (flag || has(SHELL, w) || (pcmd && body.charAt(body.length - t.length - 1) == "-" ));
  }
  SV = qc + body + qc; return k;
}

function homo(w: string): string { return has("for|fore", w) ? "4" : has("to|too|tu", w) ? "2" : w == "won" ? "1" : w == "ate" ? "8" : ""; }

function lex(lw: string[], rw: string[]): Tok[] {
  const out: Tok[] = []; const n = lw.length; let j = 0; let style = -1;
  for (let i = 0; i + 1 < n; i++) if (lw[i] == "length" && lw[i + 1] == "of") lw[i] = "len";
  while (j < n) {
    const w = lw[j];
    const pk = out.length > 0 ? out[out.length - 1].k : -1; const ps = out.length > 0 ? out[out.length - 1].s : "";
    if (w == "of" && pk == NAME && has(BUILT, ps)) { j++; continue; }
    if (homo(w).length > 0 && (pk == OPR || (pk == PUN && (ps == "(" || ps == "[" || ps == "," || ps == "{")))) { out.push(new Tok(NUM, homo(w))); j++; continue; }
    const c = numAt(lw, j);
    if (c > 0) { out.push(new Tok(NUM, NV)); j += c; continue; }
    const m = matchAt(lw, j);
    if (m > 0) {
      const kd = MV.charAt(0); const tx = MV.slice(1);
      if (kd == "Q") { j = readStr(lw, rw, j, m, tx); out.push(new Tok(STR, SV)); continue; }
      if (kd == "E") { j += m; continue; }
      if (kd == "D" && pk == KWD && ps == "for") { j += m; continue; }
      if (kd != "D") {
        j += m;
        if (kd == "P") out.push(new Tok(PUN, tx)); else if (kd == "O") out.push(new Tok(OPR, tx));
        else if (kd == "C") { const t = new Tok(CST, tx); t.known = true; out.push(t); }
        else if (kd == "K") out.push(new Tok(KWD, tx));
        else if (kd == "S") style = parseInt(tx) as i32;
        else if (kd == "M") { const parts: string[] = []; for (let q = j; q < n; q++) parts.push(rw[q]); out.push(new Tok(CMT, parts.join(" "))); j = n; }
        else out.push(new Tok(MRK, kd));
        continue;
      }
    }
    if (has(KW, w)) { out.push(new Tok(KWD, w)); j++; continue; }
    // run of plain words -> one identifier
    const parts: string[] = []; let k = j;
    while (k < n) {
      const x = lw[k]; const mm = matchAt(lw, k);
      if (mm > 0 && MV.charAt(0) != "D") break;
      if (has(KW, x) || numAt(lw, k) > 0) break;
      parts.push(x); k++;
    }
    if (parts.length == 0) { parts.push(w); k = j + 1; }
    let lead = ""; const p2: string[] = [];
    for (let q = 0; q < parts.length; q++) {
      const p = parts[q];
      if (p == "dunder" && q + 1 < parts.length) { p2.push("__" + parts[q + 1] + "__"); q++; }
      else if (p == "underscore") { if (p2.length == 0) lead += "_"; }
      else p2.push(p);
    }
    let key = ""; for (let q = 0; q < p2.length; q++) key += norm(p2[q]);
    if (style < 0 && key.length > 0 && VOC.has(key)) { const t = new Tok(NAME, VOC.get(key)); t.known = true; t.w = p2.join(" "); out.push(t); j = k; continue; }
    if (style < 0 && p2.length > 1 && parts[0] == p2[0] && has(BUILT, p2[0])) { const t = new Tok(NAME, p2[0]); t.known = true; out.push(t); j += 1; continue; }
    const st = style >= 0 ? style : ((pk == KWD && ps == "class") || (pk == MRK && ps == "X")) ? 2 : 0; style = -1;
    const t = new Tok(NAME, p2.length > 0 ? lead + fmt(p2, st) : "_"); t.w = p2.join(" "); out.push(t); j = k;
  }
  return out;
}

function P(s: string): Tok { return new Tok(PUN, s); }
function isOperand(y: Tok): bool { return y.k == NAME || y.k == NUM || y.k == STR || y.k == CST; }
function shape(t: Tok[], frag: bool): Tok[] {
  let r: Tok[] = []; let open = false;
  const isDef = t.length > 0 && t[0].k == KWD && t[0].s == "def";
  let hasParen = false;
  for (let i = 0; i < t.length; i++) { if (t[i].k == PUN && t[i].s == "(") hasParen = true; }
  for (let i = 0; i < t.length; i++) {
    const x = t[i];
    if (x.k != MRK) { r.push(x); continue; }
    if (x.s == "T") { r.push(P("(")); open = true; }
    else if (x.s == "R") { if (open) { r.push(P(")")); open = false; } else if (isDef && !hasParen) { r.push(P("(")); r.push(P(")")); } r.push(new Tok(OPR, "->")); }
    else if (x.s == "X") { if (open) { r.push(P(")")); } r.push(P("(")); open = true; }
  }
  if (open) r.push(P(")"));
  if (isDef && !hasParen && !frag && r.length >= 2) { let has2 = false; for (let i = 0; i < r.length; i++) if (r[i].k == PUN && r[i].s == "(") has2 = true; if (!has2) { const tmp: Tok[] = [r[0], r[1], P("("), P(")")]; for (let i = 2; i < r.length; i++) tmp.push(r[i]); r = tmp; } }
  // builtin call without brackets: "len items plus one" -> len(items) + 1, "range ten" -> range(10), "print hello world" -> print("hello world")
  const r2: Tok[] = []; let i = 0;
  while (i < r.length) {
    const x = r[i]; r2.push(x);
    if (x.k == NAME && x.known && has(BUILT, x.s) && i + 1 < r.length && isOperand(r[i + 1])) {
      const chain: Tok[] = []; let j = i + 1;
      while (j < r.length) { const y = r[j]; if (isOperand(y) || (y.k == PUN && (y.s == "." || y.s == ","))) { chain.push(y); j++; } else break; }
      if (x.s == "print" && chain.length == 1 && chain[0].k == NAME && !chain[0].known) chain[0] = new Tok(STR, "\"" + chain[0].w + "\"");
      r2.push(P("(")); for (let q = 0; q < chain.length; q++) r2.push(chain[q]); r2.push(P(")")); i = j; continue;
    }
    i++;
  }
  // 3 dot 14 -> 3.14 ; item two -> item_2
  const r3: Tok[] = []; i = 0;
  while (i < r2.length) {
    const x = r2[i];
    if (x.k == NUM && i + 2 < r2.length && r2[i + 1].k == PUN && r2[i + 1].s == "." && r2[i + 2].k == NUM && x.s.indexOf(".") < 0) { r3.push(new Tok(NUM, x.s + "." + r2[i + 2].s)); i += 3; continue; }
    if (x.k == NAME && !x.known && i + 1 < r2.length && r2[i + 1].k == NUM && r2[i + 1].s.indexOf(".") < 0) { r3.push(new Tok(NAME, x.s + (x.s.length == 1 ? "" : "_") + r2[i + 1].s)); i += 2; continue; }
    r3.push(x); i++;
  }
  if (!frag) {
    const st: string[] = [];
    for (let q = 0; q < r3.length; q++) { const x = r3[q]; if (x.k != PUN) continue;
      if (x.s == "(" || x.s == "[" || x.s == "{") st.push(x.s); else if ((x.s == ")" || x.s == "]" || x.s == "}") && st.length > 0) st.pop(); }
    while (st.length > 0) { const o = st.pop(); r3.push(P(o == "(" ? ")" : o == "[" ? "]" : "}")); }
    if (r3.length > 0 && r3[0].k == KWD && has(BLOCK, r3[0].s)) { const l = r3[r3.length - 1]; if (!(l.k == PUN && l.s == ":")) r3.push(P(":")); }
  }
  return r3;
}

function render(t: Tok[]): string {
  let o = ""; let pd = 0; let tight = false;
  for (let i = 0; i < t.length; i++) {
    const x = t[i]; const hp = i > 0; const p = hp ? t[i - 1] : x;
    if (x.k == CMT) { o += (o.length > 0 ? "  " : "") + "# " + x.s; continue; }
    let sp = hp; let nt = false;
    if (hp) {
      if (tight) sp = false;
      else if (p.k == PUN && "([{.".includes(p.s)) sp = false;
      else if (x.k == PUN) {
        if (",)]}:.;".includes(x.s)) sp = false;
        else if (x.s == "(" || x.s == "[") sp = !(p.k == NAME || p.k == CST || p.k == STR || (p.k == PUN && (p.s == ")" || p.s == "]")));
      } else if (x.k == OPR) {
        const cand = x.s == "-" || x.s == "+" || x.s == "~" || ((x.s == "*" || x.s == "**") && p.k == PUN && (p.s == "(" || p.s == ","));
        const opd = isOperand(p) || (p.k == PUN && (p.s == ")" || p.s == "]" || p.s == "}"));
        if (x.s == "=" && pd > 0) { sp = false; nt = true; }
        else if (cand && !opd) nt = true;
      }
    } else if (x.k == OPR && x.s == "@") nt = true;
    else if (x.k == OPR && (x.s == "-" || x.s == "*" || x.s == "**")) nt = true;
    if (sp) o += " ";
    o += x.s; tight = nt;
    if (x.k == PUN) { if (x.s == "(") pd++; else if (x.s == ")" && pd > 0) pd--; }
  }
  return o;
}

function renderWords(ws: string[], frag: bool): string {
  refreshVocab();
  return render(shape(lex(lowers(ws), ws), frag));
}
// a segment is unintelligible when every token is an unknown identifier
// (no keyword, operator, literal, or known vocabulary word gives it structure)
function onlyUnknownNames(ws: string[]): bool {
  refreshVocab();
  const t = lex(lowers(ws), ws);
  if (t.length == 0) return false;
  for (let i = 0; i < t.length; i++) if (t[i].k != NAME || t[i].known) return false;
  return true;
}
function hasUnknownNames(ws: string[]): bool {
  refreshVocab();
  const t = lex(lowers(ws), ws);
  for (let i = 0; i < t.length; i++) if (t[i].k == NAME && !t[i].known) return true;
  return false;
}
function hasStatementStructure(t: Tok[]): bool {
  for (let i = 0; i < t.length; i++) {
    const k = t[i].k;
    const s = t[i].s;
    if (k == OPR) return true;
    if (k == NAME && t[i].known) return true;
    if (k == NAME && !t[i].known && i + 1 < t.length && t[i + 1].k == PUN && t[i + 1].s == "(") return true;
    if (k == KWD && has(STMT_KW, s)) return true;
  }
  return false;
}
// conversational filler / metacommentary that is not code and not a command
const FILLER = "maybe|no|yes|ok|okay|sure|sorry|huh|what|wait|stop|never mind|nevermind|forget it|that is not what i meant|that's not what i meant|this is how we broken|this is the worst|i don't know|idk|forget about it";
function isFiller(ws: string[]): bool {
  const s = lowers(ws).join(" ");
  const a = FILLER.split("|");
  for (let i = 0; i < a.length; i++) if (s == a[i] || s.startsWith(a[i] + " ")) return true;
  return false;
}
// a leading verb that signals editor intent even without the rigid "command" prefix
const CMD_VERBS = "undo|clear|remove|delete|select|go|goto|move|cursor|replace|change|rename|add|insert|indent|dedent";
// keywords that introduce a statement (operator-keywords like not/and/or/is/in don't count alone)
const STMT_KW = "def|class|if|elif|else|for|while|try|except|finally|with|return|break|continue|pass|raise|import|from|async|await|assert|del|global|nonlocal|yield|lambda";
function isCommandIntent(ws: string[]): bool {
  if (ws.length == 0) return false;
  return has(CMD_VERBS, ws[0].toLowerCase());
}

// ---------------- editor session: shadow copy of the editor + protocol emission ----------------
let buf = ""; let cur: i32 = 0; let began = false; let pbias: i32 = 0;
const snaps: string[] = []; const snapc: i32[] = [];
let seg: string[] = []; let pend = ""; let pv = ""; let lastPv = "";

function begin(): void { if (began) return; began = true; snaps.push(buf); snapc.push(cur); emit(BEG, 0, 0, ""); }
function note(s: string): void { emit(NOTE, 0, 0, s); }
function opAdd(off: i32, s: string): void { if (s.length == 0) return; begin(); buf = buf.slice(0, off) + s + buf.slice(off); cur = off + s.length; emit(ADD, off, 0, s); }
function opRem(a: i32, b: i32): void {
  if (b <= a) return; begin(); buf = buf.slice(0, a) + buf.slice(b);
  if (cur >= b) cur -= b - a; else if (cur > a) cur = a; emit(REM, a, b, "");
}
function opRep(a: i32, b: i32, s: string): void {
  begin(); buf = buf.slice(0, a) + s + buf.slice(b);
  if (cur >= b) cur += s.length - (b - a); else if (cur > a) cur = a + s.length; emit(REP, a, b, s);
}
function opCur(p: i32): void { cur = p < 0 ? 0 : p > buf.length ? buf.length : p; emit(CUR, cur, 0, ""); }
function opSel(a: i32, b: i32): void { cur = b; emit(SEL, a, b, ""); }
function undo(): void {
  if (snaps.length == 0) { note("nothing to undo"); return; }
  buf = snaps.pop(); cur = snapc.pop(); emit(UND, 0, 0, "");
}

function inl(pos: i32, t: string): string {
  if (t.length == 0) return t;
  let pre = ""; const f = t.charAt(0);
  if (pos > 0) { const pc = buf.charCodeAt(pos - 1);
    const openish = pc == 32 || pc == 10 || pc == 40 || pc == 91 || pc == 123 || pc == 46;
    if (!openish && !",)]}:.;".includes(f) && !((f == "(" || f == "[") && (isWc(pc) || pc == 41 || pc == 93))) pre = " "; }
  let post = ""; if (pos < buf.length) { const nc = buf.charCodeAt(pos); const lc = t.charCodeAt(t.length - 1); if (isWc(nc) && (isWc(lc) || lc == 41)) post = " "; }
  return pre + t + post;
}
function lastLine(upto: i32): string {
  let s = buf.slice(0, upto); let e = s.length; while (e > 0 && (s.charCodeAt(e - 1) == 10 || s.charCodeAt(e - 1) == 32)) e--;
  s = s.slice(0, e); const j = s.lastIndexOf("\n"); return j < 0 ? s : s.slice(j + 1);
}
function lead(l: string): i32 { let i = 0; while (i < l.length && l.charCodeAt(i) == 32) i++; return i; }
function firstWord(t: string): string { let i = 0; while (i < t.length && isWc(t.charCodeAt(i))) i++; return t.slice(0, i); }

// a new def/class after a finished block: back out to the enclosing class body, or to top level
function defIndent(ind: i32): i32 {
  let lim = ind; let e = cur;
  while (e > 0) {
    const j = buf.lastIndexOf("\n", e - 1); const ln = buf.slice(j + 1, e); e = j < 0 ? 0 : j;
    const t = ln.trim(); if (t.length == 0) continue; const l = lead(ln);
    if (l < lim) { if (t.startsWith("class ")) return l + 4; lim = l; }
  }
  return 0;
}
// full-line insertion with context-aware indentation and PEP8 blank lines
function insertLine(ws: string[]): void {
  const text = renderWords(ws, false); if (text.length == 0) return;
  const atLs = cur == 0 || buf.charCodeAt(cur - 1) == 10;
  const eol = cur >= buf.length || buf.charCodeAt(cur) == 10;
  if (!atLs && !eol) { opAdd(cur, inl(cur, text)); return; }
  const L = lastLine(cur); const fw = firstWord(text);
  let ind = lead(L); let ded = false; const lt = L.trim(); const lf = firstWord(lt);
  if (lt.length > 0) {
    if (lt.endsWith(":")) ind += 4;
    else if (has("return|pass|break|continue|raise", lf) && ind >= 4) { ind -= 4; ded = true; }
  }
  if (!ded && has("else|elif|except|finally", fw) && ind >= 4 && !lt.endsWith(":")) ind -= 4;
  if ((fw == "def" || fw == "class") && ind > 0 && !lt.endsWith(":")) ind = defIndent(ind);
  ind += pbias * 4; if (ind < 0) ind = 0; pbias = 0;
  let need = 0;
  if (lt.length > 0) {
    const isImp = (lf == "import" || lf == "from") && fw != "import" && fw != "from";
    const isDef = fw == "def" || fw == "class" || (fw == "async" && text.startsWith("async def"));
    if (isDef && !lt.endsWith(":") && !lt.startsWith("@") && !lt.startsWith("#")) need = ind == 0 ? 2 : 1;
    else if (isImp) need = 1;
  }
  let have = cur == 0 ? 99 : 0;
  if (atLs && cur > 0) { let q = cur - 1; while (q >= 0 && buf.charCodeAt(q) == 10) { have++; q--; } have -= 1; }
  let pre = eol && !atLs ? "\n" : ""; for (let i = have; i < need; i++) pre += "\n";
  const body = " ".repeat(ind) + text;
  opAdd(cur, pre + body + (atLs ? "\n" : ""));
}

// ---------------- voice commands: "command <verb> ..." ----------------
let TA: i32 = 0; let TB: i32 = 0;
function curLs(): i32 { if (cur == 0) return 0; return buf.lastIndexOf("\n", cur - 1) + 1; }
function lineStart(n: i32): i32 { let p = 0; for (let i = 1; i < n; i++) { const j = buf.indexOf("\n", p); if (j < 0) return buf.length; p = j + 1; } return p; }
function lineEnd(p: i32): i32 { const j = buf.indexOf("\n", p); return j < 0 ? buf.length : j; }
function findAll(S: string): i32[] {
  const r: i32[] = []; if (S.length == 0) return r;
  let p = buf.indexOf(S);
  while (p >= 0) {
    if (bounded(p, S.length)) { r.push(p); r.push(p + S.length); }
    p = buf.indexOf(S, p + S.length);
  }
  if (r.length > 0) return r;
  const lb = buf.toLowerCase(); const ls = S.toLowerCase(); p = lb.indexOf(ls);
  while (p >= 0) {
    if (bounded(p, S.length)) { r.push(p); r.push(p + S.length); }
    p = lb.indexOf(ls, p + S.length);
  }
  if (r.length > 0) return r;
  const key = norm(S); const n = buf.length; let i = 0;   // fuzzy: same identifier spelled differently (user name = user_name = userName)
  while (i < n) {
    const c = buf.charCodeAt(i);
    if (isAlpha(c) || c == 95) { let j = i; while (j < n && isWc(buf.charCodeAt(j))) j++; if (norm(buf.slice(i, j)) == key) { r.push(i); r.push(j); } i = j; } else i++;
  }
  return r;
}
function bounded(p: i32, len: i32): bool {
  if (len <= 0) return false;
  if (isWc(buf.charCodeAt(p)) && p > 0 && isWc(buf.charCodeAt(p - 1))) return false;
  const e = p + len;
  if (isWc(buf.charCodeAt(e - 1)) && e < buf.length && isWc(buf.charCodeAt(e))) return false;
  return true;
}
function pick(r: i32[]): bool {
  if (r.length == 0) return false; let b = 0;
  for (let i = 0; i < r.length; i += 2) if (r[i] < cur) b = i;
  TA = r[b]; TB = r[b + 1]; return true;
}
function textTarget(a: string[], incl: bool): bool {   // "line N" | "this line" | "last line" | <code text>
  const al = lowers(a); if (al.length == 0) return false;
  let s = -1;
  if (al[0] == "line" && al.length > 1 && numAt(al, 1) > 0) s = lineStart(parseInt(NV) as i32);
  else if ((al[0] == "this" || al[0] == "current") && al.length > 1 && al[1] == "line") s = curLs();
  else if (al[0] == "last" && al.length > 1 && al[1] == "line") { let e = buf.length; if (e > 0 && buf.charCodeAt(e - 1) == 10) e--; s = e == 0 ? 0 : buf.lastIndexOf("\n", e - 1) + 1; }
  if (s >= 0) { const e = lineEnd(s); TA = s; TB = incl && e < buf.length ? e + 1 : e; return true; }
  if (!pick(findAll(renderWords(a, true)))) { note("no match for \"" + a.join(" ") + "\""); return false; }
  return true;
}
function locate(a: string[]): i32 {
  const al = lowers(a); const w = al.length > 0 ? al[0] : "";
  if (w == "to" && al.length > 1) return locate(a.slice(1));
  if (w == "start" || w == "top" || w == "beginning") return al.length > 2 && al[1] == "of" && al[2] == "line" ? curLs() : 0;
  if (w == "end" || w == "bottom") return al.length > 2 && al[1] == "of" && al[2] == "line" ? lineEnd(cur) : buf.length;
  if (w == "line" && al.length > 1 && numAt(al, 1) > 0) return lineStart(parseInt(NV) as i32);
  if (w == "next" && al.length > 1 && al[1] == "line") return min(lineEnd(cur) + 1, buf.length);
  if ((w == "previous" || w == "last") && al.length > 1 && al[1] == "line") { const s = curLs(); return s == 0 ? 0 : buf.lastIndexOf("\n", s - 2) + 1; }
  if ((w == "after" || w == "before") && al.length > 1) { if (!textTarget(a.slice(1), false)) return -1; return w == "after" ? TB : TA; }
  note("unknown place: " + a.join(" ")); return -1;
}
function split2(a: string[], seps: string): i32 { const al = lowers(a); for (let i = 1; i < al.length; i++) if (has(seps, al[i])) return i; return -1; }

function runCommand(ws: string[]): void {
  if (ws.length == 0) return;
  const o = ws[0].toLowerCase(); const a = ws.slice(1);
  if (o == "undo") undo();
  else if (o == "clear") { if (buf.length > 0) opRem(0, buf.length); }
  else if (o == "remove" || o == "delete") { if (textTarget(a, true)) opRem(TA, TB); }
  else if (o == "select") { if (textTarget(a, false)) opSel(TA, TB); }
  else if (o == "go" || o == "goto" || o == "move" || o == "cursor") { const p = locate(a); if (p >= 0) opCur(p); }
  else if (o == "replace" || o == "change" || o == "rename") {
    const i = split2(a, o == "replace" ? "with|by" : "to|with|by"); if (i < 0) { note("say: replace <old> with <new>"); return; }
    const old = a.slice(0, i); const nw = renderWords(a.slice(i + 1), true);
    const r = findAll(renderWords(old, true)); if (r.length == 0) { note("no match for \"" + old.join(" ") + "\""); return; }
    for (let q = r.length - 2; q >= 0; q -= 2) opRep(r[q], r[q + 1], nw);
  } else if (o == "add" || o == "insert") {
    const al = lowers(a);
    if (al.length > 2 && al[0] == "at" && al[1] == "line" && numAt(al, 2) > 0) {
      const c = numAt(al, 2); const s = lineStart(parseInt(NV) as i32); opCur(s); insertLine(a.slice(2 + c));
    } else if (al.length > 0 && (al[0] == "after" || al[0] == "before")) {
      const i = split2(a, "then"); if (i < 0) { note("say: add after <place> then <code>"); return; }
      const p = locate(a.slice(0, i)); if (p >= 0) opAdd(p, inl(p, renderWords(a.slice(i + 1), true)));
    } else insertLine(a);
  } else if (o == "indent") pbias++; else if (o == "dedent") pbias--;
  else note("unknown command: " + o);
}

function commitSeg(): void {
  const ws = seg; seg = []; began = false;
  if (ws.length == 0) return;
  const l0 = ws[0].toLowerCase();
  if (l0 == "command") runCommand(ws.slice(1));
  else if (isCommandIntent(ws)) runCommand(ws);
  else if (ws.length == 1 && (l0 == "indent" || l0 == "dedent")) pbias += l0 == "indent" ? 1 : -1;
  else if (isFiller(ws)) note("noted: " + ws.join(" "));
  else if (onlyUnknownNames(ws)) note("didn't understand: " + ws.join(" "));
  else {
    const t = lex(lowers(ws), ws);
    if (!hasStatementStructure(t) && hasUnknownNames(ws)) note("didn't understand: " + ws.join(" "));
    else insertLine(ws);
  }
}

function preview(): void {
  const ws = seg.slice(0); if (pv.length > 0) { const p = pv.split(" "); for (let i = 0; i < p.length; i++) if (p[i].length > 0) ws.push(p[i]); }
  let t = "";
  if (ws.length > 0) t = ws[0].toLowerCase() == "command" ? "command " + ws.slice(1).join(" ") : renderWords(ws, false);
  if (t != lastPv) { lastPv = t; emit(PRV, 0, 0, t); }
}
function addWord(raw: string): void {
  let w = raw; let extra = ""; let nl = false;
  while (w.length > 0 && !isWc(w.charCodeAt(w.length - 1)) && w.charCodeAt(w.length - 1) != 41 && w.charCodeAt(w.length - 1) != 34) {
    const ch = w.charAt(w.length - 1); const body = w.slice(0, w.length - 1);
    if (ch == "." && body.length > 0 && !isDig(body.charCodeAt(body.length - 1))) nl = true;
    
    w = body;
  }
  while (w.length > 0 && !isWc(w.charCodeAt(0)) && w.charCodeAt(0) != 40 && w.charCodeAt(0) != 34) w = w.slice(1);
  if (w.length > 0) word(w);
  if (extra.length > 0) word(extra);
  if (nl) commitSeg();
}
function word(w: string): void {
  const l = w.toLowerCase(); const cmd = seg.length > 0 && seg[0].toLowerCase() == "command";
  if (l == "that" && seg.length > 0 && seg[seg.length - 1].toLowerCase() == "scratch") {
    seg.pop(); if (seg.length > 0) { seg = []; note("scratched"); } else undo(); return;
  }
  if (l == "end" && cmd) { commitSeg(); return; }
  seg.push(w);
  const n = seg.length;
  if (!cmd && n >= 2 && l == "line" && (seg[n - 2].toLowerCase() == "new" || seg[n - 2].toLowerCase() == "next")) { seg.pop(); seg.pop(); commitSeg(); }
}
function pushWords(s: string): void { const p = s.split(" "); for (let i = 0; i < p.length; i++) if (p[i].length > 0) addWord(p[i]); }

// ---------------- exports ----------------
export function feed(s: string): void {   // final/streamed words, any chunk size; a trailing partial word waits for more input
  pend += s.replaceAll("\n", " ").replaceAll("\t", " "); const cut = pend.lastIndexOf(" ");
  if (cut < 0) return;
  const head = pend.slice(0, cut); pend = pend.slice(cut + 1); pv = ""; pushWords(head); preview();
}
export function partial(s: string): void { pv = (pend.length > 0 ? pend + " " : "") + s; preview(); }   // interim ASR hypothesis, replaces the previous one
export function finish(): void { pv = ""; const p = pend; pend = ""; pushWords(p); commitSeg(); preview(); }   // end of utterance
export function sync(text: string, caret: i32): void { buf = text; cur = caret; snaps.length = 0; snapc.length = 0; }   // editor changed by hand
export function text(): string { return buf; }
export function cursor(): i32 { return cur; }
