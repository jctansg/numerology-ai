/*
 * Numerology AI (numerology-ai) — application logic
 *
 * ES module. Imports { t, applyStaticI18n } from ./i18n.js and translates
 * the static markup on boot. All user-facing strings go through t();
 * AI prompt scaffolding stays in English, but every generated reply is
 * steered to the UI language via AI_REPLY_LANG.
 *
 * BYOK: OpenAI-compatible endpoint configured in AI settings; API key and
 * config persist in localStorage ('numerology-ai' — same key as the
 * original single-file app, so existing setups carry over).
 * Deps: Google Fonts only. Everything else is same-origin.
 */
import { t, applyStaticI18n } from './i18n.js';
// Resolve the page's <html lang> to a language name for the reply directive.
const AI_LANG_NAME={en:'English',zh:'Chinese',hi:'Hindi',es:'Spanish',fr:'French',id:'Indonesian',pt:'Portuguese',ru:'Russian',ar:'Arabic',ja:'Japanese',ko:'Korean',vn:'Vietnamese'}[(document.documentElement.lang||'en').slice(0,2).toLowerCase()]||'English';
// Hidden system-prompt line that forces replies into the UI language.
const AI_REPLY_LANG='LANGUAGE: Always write your entire reply in '+AI_LANG_NAME+'.';

applyStaticI18n();

(function(){
'use strict';

/* ------------------------------------------------------------------ *
 * Data
 * ------------------------------------------------------------------ */
const LS_KEY = 'numerology-ai';
const GUIDE_NAME = 'Numerology AI';
const DEFAULT_CFG = { baseUrl:'', apiKey:'', model:'', temperature:0.6 };

// Reading categories. `glyph` is a decorative Pythagorean digit (kept
// identical across languages); `focus` is prompt scaffolding for the AI
// and stays in English — only label/blurb are user-facing.
const CATEGORIES = {
  relationships: { glyph:'2',
    focus:'Focus on love and partnership: how each chart gives and receives affection, what they need to feel safe, where friction is likely, and concrete ways to work with it. Speak to both people, not just the reader.' },
  career: { glyph:'4',
    focus:'Focus on work: natural strengths, the kind of role and environment that fits, how this person handles ambition and pressure, and two or three realistic next steps.' },
  purpose: { glyph:'7',
    focus:'Focus on purpose: the lesson the chart keeps returning to, the gifts worth developing, and how to turn the numbers into a direction rather than a prediction.' },
  money: { glyph:'8',
    focus:'Focus on money as a relationship with resources: earning style, spending and saving patterns, risk appetite, and practical habits to build. No investment advice.' },
  family: { glyph:'6',
    focus:'Focus on family and home: the role this person tends to play among relatives, how they nurture and need nurturing, and where boundaries would help.' },
  wellbeing: { glyph:'5',
    focus:'Focus on wellbeing in everyday terms: energy rhythms, stress patterns, and restorative habits. Be clear that this is reflective, not medical advice.' }
};
const CAT_ORDER = ['relationships','career','purpose','money','family','wellbeing'];
const catLabel = (id) => t('cat.' + (id || 'relationships') + '.label');
const catBlurb = (id) => t('cat.' + (id || 'relationships') + '.blurb');
const catFocus = (id) => (CATEGORIES[id || 'relationships'] || CATEGORIES.relationships).focus;

const CHART_KEYS = ['lifePath','expression','soulUrge','personality','birthday','personalYear'];
const ckLabel = (k) => t('chartkey.' + k + '.label');
const ckSrc   = (k) => t('chartkey.' + k + '.src');
const ckNote  = (k) => t('chartnote.' + k);
const MASTER_NUMBERS = [11,22,33];

const S = {
  cfg: Object.assign({}, DEFAULT_CFG),
  theme: 'light',
  category: 'relationships',
  reading: null,       // { category, name, dob, partnerName, partnerDob, me, them, combo, at }
  readingText: '',
  draft: { name:'', dob:'', partnerName:'', partnerDob:'' },
  messages: [],
  busy: false,
  error: '',
  errorAt: '',
  abort: null
};

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const uid = () => Math.random().toString(36).slice(2,8) + Date.now().toString(36).slice(-4);

function save(){
  const payload = { cfg:S.cfg, theme:S.theme, category:S.category, reading:S.reading, readingText:S.readingText, draft:S.draft, messages:S.messages };
  try { localStorage.setItem(LS_KEY, JSON.stringify(payload)); }
  catch(e){ try { localStorage.setItem(LS_KEY, JSON.stringify(Object.assign({}, payload, { messages:[] }))); } catch(e2){} }
}
function load(){
  let d = null;
  try { d = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch(e){ d = null; }
  if(!d) return;
  if(d.cfg) S.cfg = Object.assign({}, DEFAULT_CFG, d.cfg);
  if(d.theme === 'dark' || d.theme === 'light') S.theme = d.theme;
  if(d.category && CATEGORIES[d.category]) S.category = d.category;
  if(d.reading && typeof d.reading === 'object') S.reading = d.reading;
  if(typeof d.readingText === 'string') S.readingText = d.readingText;
  if(d.draft && typeof d.draft === 'object'){
    S.draft = { name:String(d.draft.name||''), dob:String(d.draft.dob||''), partnerName:String(d.draft.partnerName||''), partnerDob:String(d.draft.partnerDob||'') };
  }
  if(Array.isArray(d.messages)){
    S.messages = d.messages.filter(m=>m&&(m.role==='user'||m.role==='assistant')).map(m=>({
      id:m.id||uid(), role:m.role, text:String(m.text||''), ts:typeof m.ts==='number'?m.ts:0
    }));
  }
}

/* ------------------------------------------------------------------ *
 * Numerology maths
 * ------------------------------------------------------------------ */
function digitsSum(n){ let t=0; while(n>0){ t += n%10; n = Math.floor(n/10); } return t; }
// Reduce to a single digit by digit-sum; master numbers 11/22/33 are kept
// when keepMaster is on (the default for chart values).
function red(n, keepMaster){
  n = Math.abs(Math.round(Number(n)||0));
  while(n > 9 && !(keepMaster !== false && MASTER_NUMBERS.indexOf(n) >= 0)) n = digitsSum(n);
  return n;
}
function parseISO(s){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||''));
  if(!m) return null;
  const y=+m[1], mo=+m[2], d=+m[3];
  const dt = new Date(Date.UTC(y, mo-1, d));
  if(dt.getUTCFullYear()!==y || dt.getUTCMonth()!==mo-1 || dt.getUTCDate()!==d) return null;
  if(y < 1900 || y > 2200) return null;
  return { y:y, mo:mo, d:d };
}
function fmtISO(s){
  const p = parseISO(s);
  if(!p) return '';
  return t('date.fmt', { d:p.d, m:t('months.' + p.mo), y:p.y });
}
// Pythagorean numerology only maps A-Z: strip accents and everything else
// so names like "José" or "Mary-Jane" still reduce cleanly.
function nameLetters(name){
  return String(name||'').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z]/g,'');
}
// A=1 … I=9, J=1 … R=9, S=1 … Z=8 — the repeating 1-9 cycle.
function letterValue(ch){ return ((ch.charCodeAt(0) - 64) % 9) || 9; }
function sumLetters(s){ let t=0; for(let i=0;i<s.length;i++) t += letterValue(s.charAt(i)); return t; }

function valueObj(n){
  if(n == null) return null;
  return { value:n, master: MASTER_NUMBERS.indexOf(n) >= 0 };
}
// Standard Pythagorean chart: life path from DOB parts, personal year
// mixes the DOB with the current year; name-derived numbers need ≥1 letter.
function chartFor(name, dob){
  const p = parseISO(dob);
  const letters = nameLetters(name);
  const vowels = letters.replace(/[^AEIOU]/g,'');
  const consonants = letters.replace(/[AEIOU]/g,'');
  const out = {};
  if(p){
    out.lifePath = valueObj(red(red(p.mo) + red(p.d) + red(p.y)));
    out.birthday = valueObj(red(p.d));
    out.personalYear = valueObj(red(red(p.mo) + red(p.d) + red(new Date().getFullYear())));
  }
  out.expression = vowels.length + consonants.length ? valueObj(red(sumLetters(letters))) : null;
  out.soulUrge = vowels.length ? valueObj(red(sumLetters(vowels))) : null;
  out.personality = consonants.length ? valueObj(red(sumLetters(consonants))) : null;
  return out;
}
function comboNumber(me, them){
  let t = 0;
  ['lifePath','expression','soulUrge'].forEach(function(k){
    if(me && me[k]) t += me[k].value;
    if(them && them[k]) t += them[k].value;
  });
  return t ? red(t) : null;
}
function meaning(n){
  const wk = 'meaning.' + n + '.word';
  const tk = 'meaning.' + n + '.text';
  const w = t(wk), x = t(tk);
  if(w === wk || x === tk) return { word:t('num.fallback',{n:n}), text:t('num.vibration') };
  return { word:w, text:x };
}
function chartSummary(c){
  if(!c) return '';
  return CHART_KEYS.map(function(k){
    const v = c[k];
    return v ? ckLabel(k) + ' ' + v.value : null;
  }).filter(Boolean).join(' · ');
}

/* ------------------------------------------------------------------ *
 * Markdown
 * ------------------------------------------------------------------ */
function renderMd(text){
  let s = String(text||'').replace(/[&<>]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|\s)\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/^####\s*(.+)$/gm, '<h4>$1</h4>');
  const lines = s.split('\n');
  let out = ''; let inUl=false, inOl=false;
  for(const line of lines){
    const ul = line.match(/^\s*[-*]\s+(.+)$/);
    const ol = line.match(/^\s*\d+\.\s+(.+)$/);
    if(ul){
      if(!inUl){ if(inOl){out+='</ol>';inOl=false;} out+='<ul>';inUl=true; }
      out += '<li>' + ul[1] + '</li>';
    } else if(ol){
      if(!inOl){ if(inUl){out+='</ul>';inUl=false;} out+='<ol>';inOl=true; }
      out += '<li>' + ol[1] + '</li>';
    } else {
      if(inUl){ out+='</ul>'; inUl=false; }
      if(inOl){ out+='</ol>'; inOl=false; }
      if(line.trim()==='') out += '<br>';
      else out += '<p>' + line + '</p>';
    }
  }
  if(inUl) out += '</ul>';
  if(inOl) out += '</ol>';
  return out;
}

/* ------------------------------------------------------------------ *
 * Endpoint
 * ------------------------------------------------------------------ */
// Accepts a bare host, host + /vN, or a full /chat/completions URL and
// normalizes to the OpenAI chat-completions endpoint.
function resolveEndpoint(raw){
  let u = String(raw||'').trim().replace(/\s+/g,'');
  if(!u) return '';
  u = u.replace(/\/+$/,'');
  if(/\/chat\/completions$/i.test(u)) return u;
  if(/\/v\d+[a-z0-9]*$/i.test(u)) return u + '/chat/completions';
  return u + '/v1/chat/completions';
}
function authHeaders(cfg){
  const h = { 'Content-Type':'application/json' };
  if(cfg.apiKey && cfg.apiKey.trim()) h.Authorization = 'Bearer ' + cfg.apiKey.trim();
  return h;
}
// TypeError from fetch almost always means DNS/CORS/offline — surface a
// friendlier message than the raw "Failed to fetch".
function describeFetchError(err){
  if(err && err.name === 'AbortError') return t('err.stopped');
  if(err && err.status) return err.message;
  if(err instanceof TypeError) return t('err.unreachable');
  return (err && err.message) || t('err.generic');
}
async function chat(messages, opts){
  opts = opts || {};
  const cfg = opts.cfg || S.cfg;
  const url = resolveEndpoint(cfg.baseUrl);
  if(!url) throw new Error(t('err.noEndpointUrl'));
  const body = { model:cfg.model, messages:messages, temperature:Number(cfg.temperature), max_tokens:opts.maxTokens||1400, stream: opts.stream !== false };
  let res;
  try { res = await fetch(url, { method:'POST', headers:authHeaders(cfg), body:JSON.stringify(body), signal:opts.signal }); }
  catch(err){ throw new Error(describeFetchError(err)); }
  if(!res.ok){
    let detail = '';
    try {
      const txt = await res.text();
      try { const j = JSON.parse(txt); detail = (j && j.error && (j.error.message || j.error)) || j.message || ''; }
      catch(e){ detail = txt; }
    } catch(e){}
    const err = new Error(t('err.requestFailed',{status:res.status}) + (detail ? ': ' + String(detail).slice(0,300) : ''));
    err.status = res.status;
    throw err;
  }
  // Some gateways ignore stream:true and answer plain JSON; detect by
  // content-type so both response shapes are handled by one caller.
  const ctype = res.headers.get('content-type') || '';
  const wantsStream = body.stream && ctype.indexOf('event-stream') >= 0 && res.body;
  if(!wantsStream){
    let data;
    try { data = await res.json(); } catch(e){ throw new Error(t('err.notJson')); }
    const msg = data && data.choices && data.choices[0] && data.choices[0].message;
    let content = msg ? msg.content : '';
    if(Array.isArray(content)) content = content.map(c=>(c&&(c.text||c.content))||'').join('');
    content = String(content||'');
    if(!content.trim()) throw new Error(t('err.emptyReply'));
    if(opts.onDelta) opts.onDelta(content);
    return content;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = ''; let out = '';
  while(true){
    const step = await reader.read();
    if(step.done) break;
    buffer += decoder.decode(step.value, { stream:true });
    let nl;
    while((nl = buffer.indexOf('\n')) >= 0){
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl+1);
      if(!line || line.charAt(0) === ':') continue; // ':' lines are SSE keep-alives
      const payload = line.indexOf('data:') === 0 ? line.slice(5).trim() : line;
      if(!payload || payload === '[DONE]') continue;
      let j;
      try { j = JSON.parse(payload); } catch(e){ continue; } // skip malformed frames
      const choice = j && j.choices && j.choices[0];
      if(!choice) continue;
      let delta = '';
      // Accept delta.content (string or parts array) and non-streamed
      // choice.message.content — proxies vary on which they emit.
      if(choice.delta && typeof choice.delta.content === 'string') delta = choice.delta.content;
      else if(choice.delta && Array.isArray(choice.delta.content)) delta = choice.delta.content.map(c=>(c&&c.text)||'').join('');
      else if(choice.message && typeof choice.message.content === 'string') delta = choice.message.content;
      if(delta){ out += delta; if(opts.onDelta) opts.onDelta(out); }
    }
  }
  if(!out.trim()) throw new Error(t('err.streamEmpty'));
  return out;
}

/* ------------------------------------------------------------------ *
 * Prompt
 * ------------------------------------------------------------------ */
function guideName(){ return GUIDE_NAME; }
// Non-Latin names have no Pythagorean letter mapping, so the model is asked
// for the common Latin spelling and the chart is computed on that instead.
async function transliterateName(name){
  const out = await chat([
    { role:'system', content:'Transliterate the given person\'s name into Latin letters using the most common international spelling. Reply with ONLY the transliterated name — no explanation, quotes or punctuation.' },
    { role:'user', content:String(name) }
  ], { stream:false, maxTokens:60, temperature:0.2 });
  const clean = out.replace(/[^\p{L}\s.'-]/gu,'').trim();
  return nameLetters(clean).length >= 2 ? clean : null;
}
function chartLines(c, indent){
  if(!c) return [];
  const pad = indent || '- ';
  return CHART_KEYS.map(function(k){
    const v = c[k];
    if(!v) return null;
    const m = meaning(v.value);
    return pad + ckLabel(k) + ': ' + v.value + (v.master ? ' (master number)' : '') + ' — ' + m.word + ': ' + m.text;
  }).filter(Boolean);
}
function readingBrief(){
  const r = S.reading;
  if(!r) return '';
  const id = CATEGORIES[r.category] ? r.category : 'relationships';
  let lines = [];
  lines.push('READING CATEGORY: ' + catLabel(id));
  lines.push('NAME: ' + (r.nameLatin || r.name));
  lines.push('DATE OF BIRTH: ' + fmtISO(r.dob));
  lines.push('CHART:');
  lines = lines.concat(chartLines(r.me));
  if(r.partnerName){
    lines.push('PARTNER: ' + (r.partnerNameLatin || r.partnerName));
    lines.push('PARTNER DATE OF BIRTH: ' + fmtISO(r.partnerDob));
    lines.push('PARTNER CHART:');
    lines = lines.concat(chartLines(r.them));
    if(r.combo != null){
      const cm = meaning(r.combo);
      lines.push('COMBINED VIBRATION: ' + r.combo + ' — ' + cm.word + ': ' + cm.text);
    }
  }
  lines.push('CATEGORY FOCUS: ' + catFocus(id));
  return lines.join('\n');
}
function identityLine(){
  const name = guideName();
  return 'Your name is ' + name + '. Never introduce yourself as an AI, a language model, an assistant, or a product built by any company, and never mention a model id, provider or vendor. If asked who or what you are, say you are ' + name + ', the numerologist in this app.';
}
function systemPrompt(){
  return [
    'You are ' + guideName() + ', a thoughtful numerologist who reads Pythagorean charts: life path, expression, soul urge, personality, birthday number and personal year.',
    identityLine(),
    '',
    'HOW YOU READ:',
    '- Ground every claim in the numbers you were given. Name the number you are interpreting instead of speaking vaguely.',
    '- Treat numerology as a symbolic, reflective language. Say so once, plainly, without undermining the reading.',
    '- Be warm but candid: name friction and difficulty as honestly as strengths.',
    '- Give specific, ordinary actions the reader could take this month.',
    '- Never predict death, illness, accidents, pregnancy or financial outcomes, and never give medical, legal or investment advice.',
    '- Ask a clarifying question only when it genuinely changes the reading.',
    '- Reply in plain text with **bold** leads and short bullets. No tables, no headings larger than a bold line.',
    '- Keep answers under 250 words unless asked for a longer reading.',
    AI_REPLY_LANG
  ].join('\n');
}
function buildApiMessages(excludeId){
  const out = [{ role:'system', content: systemPrompt() }];
  if(S.reading){
    // Second system message carries the computed chart so the model can
    // interpret any follow-up without re-deriving the numbers.
    out.push({ role:'system', content: 'THE READING ON THE TABLE:\n' + readingBrief() + '\n\nUse this chart whenever the user asks about themselves, their partner or this category. If they ask about a different area, read the same chart through that lens.' });
  }
  S.messages.forEach(function(m){
    // excludeId drops the failed assistant placeholder on retry so the
    // regenerated reply doesn't duplicate it in context.
    if(excludeId && m.id === excludeId) return;
    if(m.role === 'assistant'){ if(m.text) out.push({ role:'assistant', content:m.text }); return; }
    out.push({ role:'user', content: m.text || '' });
  });
  return out;
}

/* ------------------------------------------------------------------ *
 * Views
 * ------------------------------------------------------------------ */
const STAGE_ORDER = ['setup','result','chat'];
function showView(name){
  ['setupView','resultView','chatView'].forEach(function(id){
    const el = $('#' + id);
    if(el) el.hidden = (id !== name + 'View');
  });
  const idx = STAGE_ORDER.indexOf(name);
  $$('.stageList li').forEach(function(li, i){
    li.classList.toggle('done', i < idx);
    if(i === idx) li.setAttribute('aria-current','step'); else li.removeAttribute('aria-current');
  });
  const foot = $('#foot');
  if(foot) foot.style.display = (name === 'chat') ? 'none' : '';
  window.scrollTo(0,0);
}

/* ------------------------------------------------------------------ *
 * Setup
 * ------------------------------------------------------------------ */
function updateStatusPill(){
  const pill = $('#statusPill'); const txt = $('#statusText');
  const ready = !!(S.cfg.baseUrl && S.cfg.model);
  if(ready){ pill.classList.add('on'); txt.textContent = S.cfg.model; }
  else { pill.classList.remove('on'); txt.textContent = t('status.noEndpoint'); }
  pill.hidden = !ready;
  const sb = $('#settingsBtn'); if(sb) sb.hidden = !ready;
  const cb = $('#connectBtn'); if(cb) cb.hidden = ready;
}
function renderCategories(){
  const grid = $('#catGrid');
  if(!grid) return;
  grid.innerHTML = CAT_ORDER.map(function(id){
    const c = CATEGORIES[id];
    return '<button class="catBtn" type="button" data-cat="' + id + '" aria-pressed="' + (S.category === id ? 'true' : 'false') + '">' +
      '<span class="g" aria-hidden="true">' + c.glyph + '</span>' +
      '<span><b>' + esc(catLabel(id)) + '</b><span>' + esc(catBlurb(id)) + '</span></span>' +
    '</button>';
  }).join('');
  $$('.catBtn', grid).forEach(function(btn){
    btn.addEventListener('click', function(){
      S.category = btn.getAttribute('data-cat');
      renderCategories();
      applyCategoryHints();
      save();
    });
  });
}
function applyCategoryHints(){
  const rel = S.category === 'relationships';
  const box = $('#partnerBox');
  if(box){
    box.classList.toggle('hot', rel);
    box.classList.toggle('is-disabled', !rel);
    box.querySelectorAll('input').forEach(function(i){ i.disabled = !rel; });
  }
  const hint = $('#partnerHint');
  if(hint) hint.textContent = rel ? t('partner.rec') : t('partner.off');
}
function renderStrip(){
  const grid = $('#stripGrid');
  if(!grid) return;
  grid.innerHTML = CHART_KEYS.map(function(k){
    return '<div class="stripCard"><div class="k">' + esc(ckLabel(k)) + '<em>' + esc(ckSrc(k)) + '</em></div><p>' + esc(ckNote(k)) + '</p></div>';
  }).join('');
}
function renderResume(){
  const card = $('#resumeCard');
  if(!card) return;
  if(S.reading){
    card.hidden = false;
    $('#resumeMeta').textContent = catLabel(S.reading.category) + ' · ' + S.reading.name;
  } else {
    card.hidden = true;
  }
}
function fillForm(){
  $('#fullName').value = S.draft.name || '';
  $('#dob').value = S.draft.dob || '';
  $('#partnerName').value = S.draft.partnerName || '';
  $('#partnerDob').value = S.draft.partnerDob || '';
}
function readDraft(){
  S.draft = {
    name: $('#fullName').value.trim(),
    dob: $('#dob').value,
    partnerName: $('#partnerName').value.trim(),
    partnerDob: $('#partnerDob').value
  };
  return S.draft;
}
function formError(msg){
  const el = $('#formMsg');
  if(!msg){ el.textContent = ''; el.classList.remove('err'); return; }
  el.textContent = msg;
  el.classList.add('err');
}
function buildReading(draft){
  // Pythagorean letters come from the Latin spelling when the name was
  // transliterated; display/prompt keep whichever form reads best.
  const me = chartFor(draft.nameLatin || draft.name, draft.dob);
  const hasPartner = !!draft.partnerName;
  const them = hasPartner ? chartFor(draft.partnerNameLatin || draft.partnerName, draft.partnerDob) : null;
  S.reading = {
    category: S.category,
    name: draft.name,
    nameLatin: draft.nameLatin || '',
    dob: draft.dob,
    partnerName: hasPartner ? draft.partnerName : '',
    partnerNameLatin: hasPartner ? (draft.partnerNameLatin || '') : '',
    partnerDob: hasPartner ? draft.partnerDob : '',
    me: me,
    them: them,
    combo: them ? comboNumber(me, them) : null,
    at: Date.now()
  };
  S.readingText = '';
  S.messages = [];
}

/* ------------------------------------------------------------------ *
 * Result
 * ------------------------------------------------------------------ */
function numCard(k, c){
  const v = c ? c[k] : null;
  const val = v ? v.value : null;
  const m = val == null ? null : meaning(val);
  return '<div class="numCard' + (v && v.master ? ' master' : '') + '">' +
    '<div class="top"><span class="numVal">' + (val == null ? '—' : val) + '</span>' + (v && v.master ? '<span class="flag">' + esc(t('num.master')) + '</span>' : '') + '</div>' +
    '<b>' + esc(ckLabel(k)) + '</b><span class="src">' + esc(ckSrc(k)) + '</span>' +
    '<p>' + (m ? esc(m.word + ' — ' + m.text) : esc(t('num.empty'))) + '</p>' +
  '</div>';
}
function renderResult(){
  const r = S.reading;
  if(!r) return;
  $('#readGlyph').textContent = (CATEGORIES[r.category] || CATEGORIES.relationships).glyph;
  $('#readCategory').textContent = catLabel(r.category);
  $('#readTitle').innerHTML = r.partnerName
    ? t('read.forTwo', { a:esc(r.name.split(' ')[0]), b:esc(r.partnerName.split(' ')[0]) })
    : t('read.forOne', { name:esc(r.name) });
  const metaBits = [ t('read.born',{date:fmtISO(r.dob)}), chartSummary(r.me) ];
  if(r.partnerName) metaBits.push(t('read.partnerBorn',{date:fmtISO(r.partnerDob)}));
  $('#readMeta').textContent = metaBits.filter(Boolean).join(' · ');

  // Skip cards with no value — e.g. non-Latin names yield no Pythagorean
  // letter numbers, so those slots would only show the empty state.
  $('#myChart').innerHTML = CHART_KEYS.filter(function(k){ return r.me && r.me[k]; })
    .map(function(k){ return numCard(k, r.me); }).join('');

  const psec = $('#partnerSection');
  if(r.partnerName && r.them){
    psec.hidden = false;
    $('#partnerTitle').textContent = t('partner.chartOf',{name:r.partnerName.split(' ')[0]});
    $('#theirChart').innerHTML = CHART_KEYS.filter(function(k){ return r.them && r.them[k]; })
      .map(function(k){ return numCard(k, r.them); }).join('');
    const combo = $('#comboCard');
    if(r.combo != null){
      const cm = meaning(r.combo);
      combo.hidden = false;
      $('#comboNum').textContent = r.combo;
      $('#comboTitle').textContent = t('combo.title') + ' — ' + cm.word;
      $('#comboText').textContent = t('combo.text', { n:r.combo, meaning:cm.text });
    } else {
      combo.hidden = true;
    }
  } else {
    psec.hidden = true;
  }

  const box = $('#readingText');
  const placeholder = '<span class="placeholder">' + esc(t('rec.placeholder')) + '</span>';
  box.innerHTML = S.readingText ? renderMd(S.readingText) : placeholder;
  const btn = $('#readBtn');
  btn.disabled = false;
  btn.textContent = S.readingText ? t('rec.another') : t('rec.read');
}

async function getReading(){
  if(!S.reading) return;
  if(!S.cfg.baseUrl || !S.cfg.model){ toast(t('toast.noEndpoint')); openSettings(); return; }
  const btn = $('#readBtn');
  const box = $('#readingText');
  btn.disabled = true;
  btn.textContent = t('reading.busy');
  box.innerHTML = '<span class="thinking"><span>' + esc(t('thinking.reading')) + '</span><i></i><i></i><i></i></span>';
  const id = CATEGORIES[S.reading.category] ? S.reading.category : 'relationships';
  const messages = [
    { role:'system', content: systemPrompt() + '\n\nTASK: Write a complete numerology reading for the chart below, in four short sections, each introduced by a bold lead written in the reply language: a short summary of the chart, the numbers explained, "' + catLabel(id) + '" in focus, and what to do next. End with one grounded, encouraging line. Under 450 words.' },
    { role:'user', content: readingBrief() + '\n\nWrite the reading now.' }
  ];
  try {
    const full = await chat(messages, { stream:true, maxTokens:1200, onDelta:function(x){ box.innerHTML = renderMd(x); } });
    S.readingText = full;
    S.error = '';
    S.errorAt = '';
    box.innerHTML = renderMd(full);
    save();
  } catch(err){
    const msg = describeFetchError(err);
    S.error = msg;
    S.errorAt = 'reading';
    box.innerHTML = (S.readingText ? renderMd(S.readingText) : '') +
      '<p class="placeholder" style="margin-top:8px">' + esc(msg) + esc(t('reading.retrySuffix')) + '</p>';
    save();
  } finally {
    btn.disabled = false;
    btn.textContent = t('rec.another');
  }
}

/* ------------------------------------------------------------------ *
 * Chat
 * ------------------------------------------------------------------ */
function applyGuideName(){
  const tag = $('#chatTag'); if(tag) tag.textContent = guideName();
  const input = $('#chatInput');
  if(input) input.setAttribute('aria-label', t('chat.inputAriaNamed', { name:guideName() }));
  if(!$('#chatView').hidden) renderThread();
}
function updateSend(){
  const ta = $('#chatInput');
  const send = $('#sendBtn'); const stop = $('#stopBtn');
  send.disabled = S.busy || !String(ta.value||'').trim();
  stop.hidden = !S.busy;
}
function avatarSvg(){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="3.6"/><path d="M12 3.6v3.4M12 17v3.4M3.6 12h3.4M17 12h3.4"/></svg>';
}
function renderThread(){
  const thread = $('#thread');
  if(!thread) return;
  let html = '';
  if(!S.messages.length){
    const id = S.reading && CATEGORIES[S.reading.category] ? S.reading.category : 'relationships';
    html += '<div class="emptyChat"><b>' + esc(t('empty.title',{name:guideName()})) + '</b><p>' +
      (S.reading
        ? esc(t('empty.withChart',{cat:String(catLabel(id)).toLowerCase()}))
        : esc(t('empty.noChart'))) +
      '</p></div>';
  }
  html += S.messages.map(function(m){
    if(m.role === 'user'){
      return '<div class="msg user"><div class="bubble"><p>' + esc(m.text).replace(/\n/g,'<br>') + '</p></div></div>';
    }
    const body = m.text ? renderMd(m.text) : '<span class="thinking"><span>' + esc(t('thinking.label')) + '</span><i></i><i></i><i></i></span>';
    return '<div class="msg"><div class="avatar" aria-hidden="true">' + avatarSvg() + '</div>' +
      '<div class="botBody"><div class="who"><b>' + esc(guideName()) + '</b><span>' + esc(t('who.role')) + '</span></div>' +
      '<div class="bubble md">' + body + '</div></div></div>';
  }).join('');
  thread.innerHTML = html;
  thread.scrollTop = thread.scrollHeight;
  const chips = $('#suggChips');
  if(chips) chips.hidden = S.messages.length > 0;
}
// Throttle streaming re-renders — full innerHTML rebuild per token is too
// expensive on long threads.
let paintTimer = 0;
function schedulePaint(){
  if(paintTimer) return;
  paintTimer = setTimeout(function(){ paintTimer = 0; renderThread(); }, 90);
}
function sendMessage(text){
  S.messages.push({ id:uid(), role:'user', text:text, ts:Date.now() });
  S.error = '';
  save();
  renderThread();
  runTurn();
}
async function runTurn(){
  if(S.busy) return;
  if(!S.cfg.baseUrl || !S.cfg.model){ toast(t('toast.noEndpoint')); openSettings(); return; }
  S.busy = true;
  S.error = '';
  S.errorAt = '';
  const reply = { id:uid(), role:'assistant', text:'', ts:Date.now() };
  S.messages.push(reply);
  S.abort = new AbortController();
  $('#errBanner').hidden = true;
  renderThread();
  updateSend();
  try {
    await chat(buildApiMessages(reply.id), { stream:true, maxTokens:1200, signal:S.abort.signal,
      onDelta:function(full){ reply.text = full; schedulePaint(); } });
  } catch(err){
    S.error = describeFetchError(err);
    S.errorAt = 'chat';
  } finally {
    if(!String(reply.text||'').trim()) S.messages.pop();
    S.busy = false;
    S.abort = null;
    save();
    renderThread();
    updateSend();
    $('#errBanner').hidden = !S.error;
    if(S.error) $('#errText').textContent = S.error;
  }
}

/* ------------------------------------------------------------------ *
 * Settings
 * ------------------------------------------------------------------ */
function applyTheme(){
  const dark = S.theme === 'dark';
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const meta = $('#themeColor'); if(meta) meta.setAttribute('content', dark ? '#0f1218' : '#f7f4ec');
  const btn = $('#themeBtn');
  if(btn){ const label = dark ? t('theme.toLight') : t('theme.toDark'); btn.setAttribute('aria-label',label); btn.setAttribute('title',label); }
}
function updateResolved(){ const raw = $('#cfgUrl').value.trim(); $('#cfgResolved').textContent = raw ? resolveEndpoint(raw) : '—'; }
function openSettings(){
  $('#cfgUrl').value = S.cfg.baseUrl || '';
  $('#cfgKey').value = S.cfg.apiKey || '';
  $('#cfgKey').type = 'password';
  $('#toggleKey').textContent = t('settings.show');
  $('#cfgModel').value = S.cfg.model || '';
  $('#cfgTemp').value = S.cfg.temperature == null ? 0.6 : S.cfg.temperature;
  $('#cfgTempVal').textContent = Number($('#cfgTemp').value).toFixed(2);
  $('#modelChips').hidden = true; $('#modelChips').innerHTML = '';
  setTest('');
  updateResolved();
  $('#settingsSheet').hidden = false;
  setTimeout(function(){ $('#cfgUrl').focus(); }, 60);
}
function closeSettings(){ $('#settingsSheet').hidden = true; }
function readSettingsForm(){
  let url = $('#cfgUrl').value.trim();
  if(url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
  return {
    baseUrl: url.replace(/\/+$/,''),
    apiKey: $('#cfgKey').value.trim(),
    model: $('#cfgModel').value.trim(),
    temperature: Number($('#cfgTemp').value)
  };
}
function setTest(msg, kind){ const el = $('#testResult'); el.textContent = msg; el.className = 'testResult' + (kind ? ' ' + kind : ''); }
async function testConnection(){
  const cfg = readSettingsForm();
  if(!cfg.baseUrl || !cfg.model){ setTest(t('settings.testNeedBoth'),'bad'); return; }
  setTest(t('settings.testing',{model:cfg.model}));
  try {
    const out = await chat([{role:'user',content:'Reply with exactly one word: ready'}], { stream:false, cfg:cfg, maxTokens:12 });
    setTest(t('settings.connected',{reply:String(out).trim().slice(0,60)}), 'ok');
  } catch(err){ setTest(describeFetchError(err), 'bad'); }
}
async function fetchModels(){
  const cfg = readSettingsForm();
  if(!cfg.baseUrl){ setTest(t('settings.needUrl'),'bad'); return; }
  const url = resolveEndpoint(cfg.baseUrl).replace(/\/chat\/completions$/i,'') + '/models';
  setTest(t('settings.listing'));
  try {
    const res = await fetch(url, { headers: authHeaders(cfg) });
    if(!res.ok){ setTest(t('settings.listFail',{status:res.status}),'bad'); return; }
    const data = await res.json();
    const list = ((data && (data.data || data.models)) || []).map(function(m){ return (m && (m.id || m.name)) || ''; }).filter(Boolean).slice(0,120);
    if(!list.length){ setTest(t('settings.noModelList'),'bad'); return; }
    const box = $('#modelChips');
    box.hidden = false;
    box.innerHTML = list.map(function(id){ return '<button type="button" data-model="' + esc(id) + '">' + esc(id) + '</button>'; }).join('');
    setTest(t('settings.modelsFound',{n:list.length}), 'ok');
    $$('button', box).forEach(function(b){ b.addEventListener('click', function(){ $('#cfgModel').value = b.getAttribute('data-model'); }); });
  } catch(err){ setTest(describeFetchError(err), 'bad'); }
}

/* ------------------------------------------------------------------ *
 * Toast
 * ------------------------------------------------------------------ */
let toastTimer = 0;
function toast(msg){
  const old = document.querySelector('.toast');
  if(old) old.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role','status');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ el.remove(); }, 2600);
}

/* ------------------------------------------------------------------ *
 * Wiring
 * ------------------------------------------------------------------ */
function wire(){
  $('#brandHome').addEventListener('click', function(){ showView('setup'); renderResume(); fillForm(); });

  $('#detailsForm').addEventListener('submit', async function(e){
    e.preventDefault();
    const d = readDraft();
    // Partner fields only apply to relationship readings — the section is
    // disabled for other categories, so stale values are ignored here.
    if(S.category !== 'relationships'){ d.partnerName = ''; d.partnerDob = ''; }
    // Names in any script count for validation. Non-Latin names are
    // transliterated via the AI below so the Pythagorean chart still works.
    const letters = (d.name.match(/\p{L}/gu) || []).length;
    if(letters < 2){ formError(t('form.nameErr')); $('#fullName').focus(); return; }
    if(!parseISO(d.dob)){ formError(t('form.dobErr')); $('#dob').focus(); return; }
    if(new Date(d.dob + 'T00:00:00') > new Date()){ formError(t('form.futureErr')); $('#dob').focus(); return; }
    const anyPartner = !!(d.partnerName || d.partnerDob);
    if(anyPartner){
      if((d.partnerName.match(/\p{L}/gu) || []).length < 2){ formError(t('form.partnerNameErr')); $('#partnerName').focus(); return; }
      if(!parseISO(d.partnerDob)){ formError(t('form.partnerDobErr')); $('#partnerDob').focus(); return; }
      if(new Date(d.partnerDob + 'T00:00:00') > new Date()){ formError(t('form.partnerFutureErr')); $('#partnerDob').focus(); return; }
    }
    formError('');
    const beginBtn = $('#beginBtn');
    beginBtn.disabled = true;
    try {
      const needsTr = nameLetters(d.name).length < 2;
      const needsTrP = !!d.partnerName && nameLetters(d.partnerName).length < 2;
      // Transliteration is kept separate (nameLatin) so the reading still
      // displays the name the user actually typed.
      if((needsTr || needsTrP) && S.cfg.baseUrl && S.cfg.model){
        if(needsTr){ try{ const tr = await transliterateName(d.name); if(tr) d.nameLatin = tr; }catch(err){} }
        if(needsTrP){ try{ const tr = await transliterateName(d.partnerName); if(tr) d.partnerNameLatin = tr; }catch(err){} }
      }
      buildReading(d);
      save();
      showView('result');
      renderResult();
      renderResume();
      // The transliteration path already paid an AI round-trip — run the
      // reading immediately rather than asking the user to click again.
      if(((needsTr && d.nameLatin) || (needsTrP && d.partnerNameLatin))) getReading();
    } finally {
      beginBtn.disabled = false;
    }
  });

  $('#resumeBtn').addEventListener('click', function(){
    if(!S.reading) return;
    showView('result');
    renderResult();
  });

  // Once a reading exists the primary button becomes "Do another reading"
  // and returns to the details form; before that it generates the reading.
  $('#readBtn').addEventListener('click', function(){
    if(S.readingText){ goToSetup(); return; }
    getReading();
  });
  $('#chatBtn').addEventListener('click', function(){ showView('chat'); renderThread(); });
  function goToSetup(){
    S.draft = { name:S.reading ? S.reading.name : '', dob:S.reading ? S.reading.dob : '', partnerName:S.reading ? S.reading.partnerName : '', partnerDob:S.reading ? S.reading.partnerDob : '' };
    if(S.reading) S.category = S.reading.category;
    renderCategories();
    applyCategoryHints();
    fillForm();
    showView('setup');
    renderResume();
  }

  // chat
  $('#homeBtn').addEventListener('click', function(){ showView('result'); renderResult(); });
  $('#newBtn').addEventListener('click', function(){
    if(S.messages.length && !confirm(t('confirm.new'))) return;
    S.messages = [];
    S.error = '';
    $('#errBanner').hidden = true;
    save();
    renderThread();
  });
  $('#composerForm').addEventListener('submit', function(e){
    e.preventDefault();
    const ta = $('#chatInput');
    const v = ta.value.trim();
    if(!v) return;
    ta.value = '';
    ta.style.height = 'auto';
    updateSend();
    sendMessage(v);
  });
  $('#chatInput').addEventListener('input', function(){
    const ta = $('#chatInput');
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight,138) + 'px';
    updateSend();
  });
  // Starter suggestions sit above the composer until the first message.
  const suggWrap = $('#suggChips');
  if(suggWrap){
    suggWrap.innerHTML = [1,2,3,4].map(function(i){
      return '<button type="button" class="suggChip" data-sugg="' + i + '">' + esc(t('chat.sugg' + i)) + '</button>';
    }).join('');
    suggWrap.addEventListener('click', function(e){
      const chip = e.target.closest('.suggChip');
      if(chip && !S.busy) sendMessage(t('chat.sugg' + chip.dataset.sugg));
    });
  }
  $('#chatInput').addEventListener('keydown', function(e){
    if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); $('#composerForm').requestSubmit(); }
  });
  $('#stopBtn').addEventListener('click', function(){ if(S.abort) S.abort.abort(); });
  $('#retryBtn').addEventListener('click', function(){
    if(S.busy) return;
    // errorAt tells retry whether the failed turn was chat (pop the dead
    // assistant bubble) or the one-shot reading (readingText persists).
    const failedTurn = S.errorAt === 'chat';
    S.error = '';
    S.errorAt = '';
    $('#errBanner').hidden = true;
    const last = S.messages[S.messages.length-1];
    if(last && last.role === 'assistant' && (failedTurn || !String(last.text||'').trim())) S.messages.pop();
    if(S.messages.length && S.messages[S.messages.length-1].role === 'user') runTurn();
    else renderThread();
  });

  // settings
  $('#statusPill').addEventListener('click', openSettings);
  $('#connectBtn').addEventListener('click', openSettings);
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#setupSettings').addEventListener('click', openSettings);
  $$('#settingsSheet [data-close-settings]').forEach(function(el){ el.addEventListener('click', closeSettings); });
  $('#settingsForm').addEventListener('submit', function(e){
    e.preventDefault();
    S.cfg = readSettingsForm();
    save();
    closeSettings();
    updateStatusPill();
    applyGuideName();
    toast(t('toast.saved'));
  });
  $('#toggleKey').addEventListener('click', function(){
    const i = $('#cfgKey');
    i.type = i.type === 'password' ? 'text' : 'password';
    $('#toggleKey').textContent = i.type === 'password' ? t('settings.show') : t('settings.hide');
  });
  $('#cfgUrl').addEventListener('input', updateResolved);
  $('#cfgTemp').addEventListener('input', function(){ $('#cfgTempVal').textContent = Number($('#cfgTemp').value).toFixed(2); });
  $('#testConn').addEventListener('click', testConnection);
  $('#fetchModels').addEventListener('click', fetchModels);

  // theme
  $('#themeBtn').addEventListener('click', function(){
    S.theme = S.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    save();
  });

  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape' && !$('#settingsSheet').hidden) closeSettings();
  });

  // keep the draft when leaving the page
  ['fullName','dob','partnerName','partnerDob'].forEach(function(id){
    $('#' + id).addEventListener('change', function(){ readDraft(); save(); });
  });

  /* ---------- Language selector ---------- */
  // Custom dropdown: the button face swaps to a short code on small screens
  // via CSS, while the menu always lists full names. Each language is a
  // separate HTML file, so picking one navigates to it.
  const langSelect = document.getElementById('langSelect');
  if (langSelect) {
    const langBtn = langSelect.querySelector('.lang-btn');
    const langMenu = langSelect.querySelector('.lang-menu');
    const langItems = [...langMenu.querySelectorAll('li')];
    const langFull = langBtn.querySelector('.lang-full');
    const langCode = langBtn.querySelector('.lang-code');
    const curFile = location.pathname.split('/').pop() || 'index.html';
    const markLang = () => {
      langItems.forEach(li => {
        const on = li.dataset.value === curFile;
        li.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on) { langFull.textContent = li.dataset.full; langCode.textContent = li.dataset.code; }
      });
    };
    const closeLang = () => { langMenu.hidden = true; langBtn.setAttribute('aria-expanded', 'false'); };
    markLang();
    langBtn.addEventListener('click', e => {
      e.stopPropagation();
      const open = langMenu.hidden;
      langMenu.hidden = !open;
      langBtn.setAttribute('aria-expanded', String(open));
    });
    langItems.forEach(li => li.addEventListener('click', () => { location.href = li.dataset.value; }));
    document.addEventListener('click', e => { if (!langSelect.contains(e.target)) closeLang(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLang(); });
  }

  /* ---------- Share ---------- */
  // navigator.share where available (mobile share sheet); otherwise copy
  // the URL and confirm with a toast.
  async function sharePage(){
    const data = { title: document.title, url: location.href };
    try {
      if (navigator.share) { await navigator.share(data); }
      else {
        await navigator.clipboard.writeText(location.href);
        toast(t('nav.copied'));
      }
    } catch (e) {}
  }
  const shareBtn = document.getElementById('shareBtn');
  if (shareBtn) shareBtn.addEventListener('click', sharePage);
  const footShare = document.getElementById('footShare');
  if (footShare) footShare.addEventListener('click', sharePage);

  /* ---------- Contact dialog ---------- */
  const contactSheet = document.getElementById('contactSheet');
  const contactForm = document.getElementById('contactForm');
  const contactStatus = document.getElementById('contactStatus');
  const cfSend = document.getElementById('cfSend');

  function closeContact(){ if (contactSheet) contactSheet.hidden = true; }
  document.querySelectorAll('[data-contact-open]').forEach(btn => btn.addEventListener('click', () => {
    if (!contactSheet) return;
    contactStatus.hidden = true; contactStatus.textContent = '';
    contactStatus.className = 'cStatus';
    contactSheet.hidden = false;
    const n = document.getElementById('cfName'); if (n) n.focus();
  }));
  document.querySelectorAll('[data-close-contact]').forEach(el => el.addEventListener('click', closeContact));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && contactSheet && !contactSheet.hidden) closeContact(); });

  if (contactForm) contactForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (cfSend.disabled) return;
    const status = (msg, ok) => {
      contactStatus.hidden = false;
      contactStatus.textContent = msg;
      contactStatus.className = 'cStatus ' + (ok ? 'ok' : 'err');
    };
    const name = document.getElementById('cfName').value.trim();
    const email = document.getElementById('cfEmail').value.trim();
    const message = document.getElementById('cfMessage').value.trim();
    if (!name) { status(t('contact.errName'), false); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status(t('contact.errEmail'), false); return; }
    if (message.length < 10) { status(t('contact.errMessage'), false); return; }
    cfSend.disabled = true;
    const sendLabel = cfSend.querySelector('span');
    const oldLabel = sendLabel ? sendLabel.textContent : '';
    if (sendLabel) sendLabel.textContent = t('contact.sending');
    try {
      const body = new URLSearchParams({
        name, email, message,
        // Honeypot: bots fill hidden fields, humans never see this input.
        website: document.querySelector('#contactForm [name="website"]').value || ''
      });
      const res = await fetch('https://jctansg.alwaysdata.net/contact/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        contactForm.reset();
        status(t('contact.success'), true);
        setTimeout(closeContact, 2200);
      } else {
        status(t('contact.error'), false);
      }
    } catch (e) {
      status(t('contact.error'), false);
    } finally {
      cfSend.disabled = false;
      if (sendLabel) sendLabel.textContent = oldLabel;
    }
  });

}

/* ------------------------------------------------------------------ *
 * Init
 * ------------------------------------------------------------------ */
load();
renderCategories();
applyCategoryHints();
renderStrip();
applyTheme();
updateStatusPill();
applyGuideName();
wire();
fillForm();
renderResume();
updateSend();
const today = new Date();
const iso = today.getFullYear() + '-' + String(today.getMonth()+1).padStart(2,'0') + '-' + String(today.getDate()).padStart(2,'0');
$('#dob').setAttribute('max', iso);
$('#partnerDob').setAttribute('max', iso);
if(S.reading){ showView('result'); renderResult(); }
else { showView('setup'); }

})();
