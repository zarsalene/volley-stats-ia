/* Volley Stats IA - extra features added after the main build:
   1. Team logos for the league clubs (window.__vsLogos, filled by logos/logos.js).
   2. AI report prompt in the app language, with a language check and one retry.
   3. Match report saved as a PDF file.
   4. Start screen (splash) that fades out when the app is ready. */
(function () {
  'use strict';

  window.__vsLogos = window.__vsLogos || {};

  /* ---------- 2. AI report in the app language ---------- */

  var PROMPTS = {
    fr: {
      system: 'Tu es un entraîneur de volley-ball expérimenté et un analyste. Écris uniquement en français. Sois concret, positif mais honnête. Utilise seulement les faits donnés ; n’invente jamais de chiffres.',
      facts: 'Faits du match {team} contre {opp} :',
      top: 'Meilleurs joueurs : ',
      weak: 'Points faibles : ',
      task: 'Écris un court rapport d’entraîneur (environ 150 mots) avec : 1) ce qui a décidé le match, 2) les deux joueurs clés, 3) trois priorités pour l’entraînement de la semaine prochaine.',
      only: 'Réponds uniquement en français.',
      strict: 'IMPORTANT : écris tout le rapport en français. Pas d’anglais, pas de chinois.'
    },
    ar: {
      system: 'أنت مدرب كرة طائرة ومحلل ذو خبرة. اكتب باللغة العربية الفصحى فقط. كن دقيقًا وإيجابيًا وصادقًا. استخدم الحقائق المعطاة فقط، ولا تخترع أي أرقام.',
      facts: 'معطيات مباراة {team} ضد {opp}:',
      top: 'أفضل اللاعبين: ',
      weak: 'نقاط الضعف: ',
      task: 'اكتب تقريرًا قصيرًا للمدرب (حوالي 150 كلمة) يتضمن: 1) ما الذي حسم المباراة، 2) اللاعبَين الأبرز، 3) ثلاث أولويات لتدريبات الأسبوع القادم.',
      only: 'أجب باللغة العربية فقط.',
      strict: 'مهم: اكتب التقرير كله باللغة العربية فقط، بدون أي كلمة إنجليزية أو صينية.'
    },
    en: {
      system: 'You are an experienced volleyball coach and analyst. Write in English only. Be concrete, positive but honest. Use only the facts given; never invent numbers.',
      facts: 'Match facts for {team} vs {opp}:',
      top: 'Top players: ',
      weak: 'Weak points: ',
      task: 'Write a short coach report (about 150 words) with: 1) what decided the match, 2) the two key players, 3) three priorities for next week\'s training.',
      only: 'Answer in English only.',
      strict: 'IMPORTANT: write the whole report in English only. No Chinese, no other language.'
    }
  };

  function pick(lang) { return PROMPTS[lang] || PROMPTS.fr; }

  // e = the report object of the app (summary, kpis, mvp, setNotes, weaknesses, teamName, match)
  window.__vsPrompt = function (e, lang) {
    var L = pick(lang);
    var facts = [].concat(
      e.summary,
      e.kpis.filter(function (k) { return k.value != null; })
        .map(function (k) { return k.label + ': ' + k.text + (k.grade ? ' (' + k.grade + ')' : ''); }),
      [L.top + e.mvp.map(function (m) { return m.text; }).join(' | ')],
      e.setNotes,
      [L.weak + e.weaknesses.join(' ')]
    ).join('\n');
    var head = L.facts.replace('{team}', e.teamName).replace('{opp}', e.match.opponent);
    return [
      { role: 'system', content: L.system },
      { role: 'user', content: head + '\n' + facts + '\n\n' + L.task + '\n' + L.only }
    ];
  };

  function countWords(text, words) {
    var m = text.toLowerCase().match(new RegExp('(^|[^\\p{L}])(' + words.join('|') + ')(?=[^\\p{L}]|$)', 'gu'));
    return m ? m.length : 0;
  }

  // true when the text is in the wanted language (rough check on letters and common words)
  function langOk(text, lang) {
    if (!text) return true;
    if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text)) return false;
    var letters = text.match(/\p{L}/gu) || [];
    if (letters.length < 12) return true;
    var arabic = (text.match(/[\u0600-\u06FF]/g) || []).length / letters.length;
    if (lang === 'ar') return arabic > 0.6;
    if (arabic > 0.1) return false;
    var fr = countWords(text, ['le', 'la', 'les', 'des', 'est', 'une', 'pour', 'avec', 'dans', 'et', 'du']);
    var en = countWords(text, ['the', 'and', 'is', 'with', 'for', 'of', 'to', 'are', 'this']);
    return lang === 'en' ? en >= fr : fr >= en;
  }

  // Runs the AI. If the answer is in the wrong language, runs it one more time with a stricter order.
  window.__vsGen = async function (ai, messages, onText, lang) {
    var out = await ai.generate(messages, onText);
    if (langOk(out, lang)) return out;
    var strict = messages.slice();
    strict[0] = { role: 'system', content: messages[0].content + '\n' + pick(lang).strict };
    onText('');
    return ai.generate(strict, onText);
  };

  /* ---------- 3. Report as PDF ---------- */

  var PDF_TEXT = {
    fr: { making: '⏳ Création du PDF…', done: '✓ PDF prêt', fail: '✗ PDF impossible : ' },
    ar: { making: '⏳ جارٍ إنشاء ملف PDF…', done: '✓ ملف PDF جاهز', fail: '✗ تعذّر إنشاء PDF: ' },
    en: { making: '⏳ Making the PDF…', done: '✓ PDF ready', fail: '✗ Could not make the PDF: ' }
  };

  function loadScript(src) {
    return new Promise(function (ok, fail) {
      if (document.querySelector('script[data-vs="' + src + '"]')) return ok();
      var s = document.createElement('script');
      s.src = src; s.dataset.vs = src;
      s.onload = function () { ok(); };
      s.onerror = function () { fail(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
  }

  function waitImages(doc) {
    return Promise.all(Array.prototype.map.call(doc.images, function (img) {
      return img.complete ? null : new Promise(function (r) { img.onload = img.onerror = r; });
    }));
  }

  async function savePdf(pdf, name) {
    var cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins.Filesystem && cap.Plugins.Share) {
      var data = pdf.output('datauristring').split(',')[1];
      var file = await cap.Plugins.Filesystem.writeFile({ path: name, data: data, directory: 'CACHE' });
      try {
        await cap.Plugins.Share.share({ title: name, url: file.uri, dialogTitle: name });
      } catch (err) {
        if (!/cancel/i.test(String(err))) throw err;
      }
      return;
    }
    pdf.save(name);
  }

  window.__vsLoad = loadScript;

  // html = full report page made by the app. name = file name ending in .pdf
  window.__vsPdf = async function (html, name, toast, lang) {
    var T = PDF_TEXT[lang] || PDF_TEXT.fr;
    var frame;
    try {
      toast && toast(T.making);
      await loadScript('./vendor/html2canvas.min.js');
      await loadScript('./vendor/jspdf.umd.min.js');

      // Draw the report at A4 width (794 CSS px) in a hidden frame.
      frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;';
      document.body.appendChild(frame);
      await new Promise(function (r) { frame.onload = r; frame.srcdoc = html; });
      var doc = frame.contentDocument;
      doc.body.style.background = '#ffffff';
      if (doc.fonts && doc.fonts.ready) await doc.fonts.ready;
      await waitImages(doc);
      frame.style.height = doc.documentElement.scrollHeight + 'px';

      var scale = 2;
      var canvas = await window.html2canvas(doc.body, {
        scale: scale, backgroundColor: '#ffffff', useCORS: true,
        windowWidth: 794, windowHeight: doc.documentElement.scrollHeight
      });

      // Places where a page may end: the bottom of each report block.
      var bodyTop = doc.body.getBoundingClientRect().top;
      var cuts = Array.prototype.map.call(doc.querySelectorAll('.panel, .board-x, .pcardr, tr'), function (el) {
        return Math.round((el.getBoundingClientRect().bottom - bodyTop) * scale);
      }).sort(function (a, b) { return a - b; });

      var jsPDF = window.jspdf.jsPDF;
      var pdf = new jsPDF({ unit: 'pt', format: 'a4' });
      var margin = 24;
      var pw = pdf.internal.pageSize.getWidth() - margin * 2;
      var ph = pdf.internal.pageSize.getHeight() - margin * 2;
      var pxPerPt = canvas.width / pw;
      var pageH = Math.floor(ph * pxPerPt);

      var y = 0, first = true;
      while (y < canvas.height - 2) {
        var end = Math.min(y + pageH, canvas.height);
        if (end < canvas.height) {
          var best = 0;
          cuts.forEach(function (c) { if (c > y + pageH * 0.4 && c <= end) best = c; });
          if (best) end = best;
        }
        var part = document.createElement('canvas');
        part.width = canvas.width; part.height = end - y;
        var ctx = part.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, part.width, part.height);
        ctx.drawImage(canvas, 0, y, part.width, part.height, 0, 0, part.width, part.height);
        if (!first) pdf.addPage();
        pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, pw, part.height / pxPerPt);
        first = false;
        y = end;
      }

      frame.remove(); frame = null;
      await savePdf(pdf, name);
      toast && toast(T.done);
    } catch (err) {
      if (frame) frame.remove();
      console.error(err);
      toast && toast(T.fail + (err && err.message || err));
    }
  };

  /* ---------- 4. Start screen ---------- */

  function hideSplash() {
    var el = document.getElementById('vs-splash');
    if (!el) return;
    el.classList.add('vs-hide');
    setTimeout(function () { el.remove(); }, 450);
  }
  var started = Date.now();
  window.addEventListener('load', function () {
    setTimeout(hideSplash, Math.max(0, 1700 - (Date.now() - started)));
  });
  setTimeout(hideSplash, 4000); // never block the app
})();

/* ---------- 5. Court line-up per set, with subs ----------
   Each set keeps set.lineup = 6 player ids; index 0 = position 1 ... index 5 = position 6.
   The line-up turns by one place each time we win back the serve (side-out),
   plus set.rotAdj for corrections by hand. */
(function () {
  'use strict';

  var TXT = {
    fr: { net: 'Filet', bench: 'Remplaçants', edit: 'Modifier', done: 'Terminé', rotate: 'Rotation',
      setup: 'Touchez une place, puis un joueur. Touchez deux places pour les échanger.',
      pickIn: 'Qui entre à la place de {name} ?', cancel: 'Annuler', sub: 'Changer',
      subDone: 'Changement : {out} ⇄ {in}', empty: 'Tous les joueurs sont sur le terrain.' },
    ar: { net: 'الشبكة', bench: 'الاحتياط', edit: 'تعديل', done: 'تم', rotate: 'دوران',
      setup: 'المس مركزًا ثم لاعبًا. المس مركزين لتبديلهما.',
      pickIn: 'من يدخل مكان {name}؟', cancel: 'إلغاء', sub: 'تبديل',
      subDone: 'تبديل: {out} ⇄ {in}', empty: 'كل اللاعبين في الملعب.' },
    en: { net: 'Net', bench: 'Subs', edit: 'Edit', done: 'Done', rotate: 'Rotate',
      setup: 'Tap a position, then a player. Tap two positions to swap them.',
      pickIn: 'Who comes in for {name}?', cancel: 'Cancel', sub: 'Sub',
      subDone: 'Substitution: {out} ⇄ {in}', empty: 'All players are on the court.' }
  };
  function T() { var V = window.__vs; return TXT[V && V.f()] || TXT.fr; }

  var FRONT = [4, 3, 2], BACK = [5, 6, 1];

  function curSet(m) { return m.sets[m.sets.length - 1]; }

  // Line-up of the current set. A new set starts with the line-up of the set before.
  function lineup(m) {
    var set = curSet(m);
    if (!Array.isArray(set.lineup)) {
      var prev = m.sets[m.sets.length - 2];
      set.lineup = prev && Array.isArray(prev.lineup) ? prev.lineup.slice() : [null, null, null, null, null, null];
      set.rotAdj = 0;
      window.__vs.s();
    }
    // a player removed from the roster leaves the court
    for (var i = 0; i < 6; i++) if (set.lineup[i] && m.roster.indexOf(set.lineup[i]) < 0) set.lineup[i] = null;
    return set.lineup;
  }

  // Number of side-outs we won in the current set (each one = one rotation).
  function rotation(m) {
    var V = window.__vs, idx = m.sets.length - 1, set = m.sets[idx];
    var server = set.firstServe, n = 0;
    m.events.forEach(function (ev) {
      if (ev.set !== idx) return;
      var w = V.v(ev);
      if (!w) return;
      if (w === 'us' && server !== 'us') n++;
      server = w;
    });
    return ((n + (set.rotAdj || 0)) % 6 + 6) % 6;
  }

  // base index of the player shown at position pos (1..6)
  function baseIndex(m, pos) { return (pos - 1 + rotation(m)) % 6; }
  function onCourt(m, id) { return lineup(m).indexOf(id) >= 0; }
  function editing(m) { var V = window.__vs; return V.I.vsEdit || lineup(m).some(function (x) { return !x; }); }

  function slot(m, pos) {
    var V = window.__vs, I = V.I, id = lineup(m)[baseIndex(m, pos)], pl = id && V.z(id);
    var edit = editing(m);
    var cls = 'pbtn vs-slot' + (pl ? '' : ' empty') + (edit && I.vsSlot === pos ? ' pick' : '') +
      (!edit && pl && I.sel === id ? ' on' : '') + (I.vsOut && I.vsOut === id ? ' out' : '');
    var act = edit ? 'data-act="vsSlot" data-v="' + pos + '"' : (pl ? 'data-act="sel" data-id="' + id + '"' : 'data-act="vsSlot" data-v="' + pos + '"');
    var body = pl ? '<span>' + V.P(pl.number || '') + '</span><small>' + V.P(V.B(pl.name)) + '</small>' : '<span>+</span>';
    return '<button class="' + cls + '" ' + act + '><em class="vs-pos">' + pos + '</em>' + body + '</button>';
  }

  window.__vsCourt = function (m, roster) {
    var V = window.__vs, I = V.I, t = T(), lu = lineup(m), edit = editing(m);
    var bench = roster.filter(function (p) { return lu.indexOf(p.id) < 0; });
    var out = I.vsOut && V.z(I.vsOut);
    var head = out
      ? '<p class="vs-hint on">' + V.P(t.pickIn.replace('{name}', V.B(out.name))) + '</p>'
      : edit ? '<p class="vs-hint">' + t.setup + '</p>' : '';
    return '<div class="vs-court" aria-label="court">' +
      '<div class="vs-net">' + t.net + '</div>' +
      '<div class="vs-row">' + FRONT.map(function (p) { return slot(m, p); }).join('') + '</div>' +
      '<div class="vs-3m"></div>' +
      '<div class="vs-row">' + BACK.map(function (p) { return slot(m, p); }).join('') + '</div>' +
      '</div>' +
      '<div class="vs-tools">' +
        '<b>' + t.bench + '</b>' +
        (out ? '<button class="ghost vs-btn" data-act="vsCancel">' + t.cancel + '</button>'
             : '<button class="ghost vs-btn" data-act="vsRotate">' + window.__vsIcons.L.rotate + ' ' + t.rotate + '</button>' +
               '<button class="ghost vs-btn' + (edit ? ' on' : '') + '" data-act="vsEdit">' + (edit ? t.done : t.edit) + '</button>') +
      '</div>' + head +
      '<div class="vs-bench' + (out || (edit && I.vsSlot) ? ' ready' : '') + '">' +
        (bench.length ? bench.map(function (p) {
          return '<button class="rchip" data-act="vsBench" data-id="' + p.id + '"><b>' + V.P(p.number || '') + '</b> ' + V.P(V.B(p.name)) + '</button>';
        }).join('') : '<span class="muted">' + t.empty + '</span>') +
      '</div>';
  };

  // "Sub" button in the action tray, only for a player on the court
  window.__vsSubBtn = function (pl) {
    var V = window.__vs, m = V.R();
    return m && onCourt(m, pl.id) ? '<button class="ghost vs-btn" data-act="vsOut" data-id="' + pl.id + '">' + window.__vsIcons.L.swap + ' ' + T().sub + '</button>' : '';
  };

  function save() { window.__vs.s(); }

  // These actions run before the app's own click handler, which then redraws the screen.
  var ACTIONS = {
    vsEdit: function (m) {
      var I = window.__vs.I;
      if (editing(m) && !lineup(m).some(function (x) { return !x; })) I.vsEdit = false;
      else I.vsEdit = true;
      I.vsSlot = null; I.sel = null; I.skill = null;
    },
    vsRotate: function (m) { var set = curSet(m); set.rotAdj = (set.rotAdj || 0) + 1; save(); },
    vsCancel: function () { window.__vs.I.vsOut = null; },
    vsOut: function (m, el) { var I = window.__vs.I; I.vsOut = el.dataset.id; I.sel = null; I.skill = null; },
    vsSlot: function (m, el) {
      var I = window.__vs.I, pos = +el.dataset.v, lu = lineup(m);
      I.vsEdit = true;
      if (I.vsSlot && I.vsSlot !== pos) {          // second position: swap the two places
        var a = baseIndex(m, I.vsSlot), b = baseIndex(m, pos), tmp = lu[a];
        lu[a] = lu[b]; lu[b] = tmp; I.vsSlot = null; save();
      } else {
        I.vsSlot = I.vsSlot === pos ? null : pos;
      }
    },
    vsBench: function (m, el) {
      var V = window.__vs, I = V.I, id = el.dataset.id, lu = lineup(m);
      if (I.vsOut) {                                // substitution
        var i = lu.indexOf(I.vsOut), outP = V.z(I.vsOut), inP = V.z(id);
        if (i >= 0) {
          lu[i] = id;
          (curSet(m).subs = curSet(m).subs || []).push({ out: I.vsOut, in: id, ts: Date.now() });
          save();
          V.H(T().subDone.replace('{out}', V.B(outP.name)).replace('{in}', V.B(inP.name)));
        }
        I.vsOut = null;
      } else if (editing(m) && I.vsSlot) {          // put this player on the chosen position
        lu[baseIndex(m, I.vsSlot)] = id;
        save();
        var free = [4, 3, 2, 5, 6, 1].filter(function (p) { return !lu[baseIndex(m, p)]; });
        I.vsSlot = free.length ? free[0] : null;    // go on to the next empty place
      } else if (editing(m)) {                      // no place chosen: fill the first empty one
        var next = [4, 3, 2, 5, 6, 1].filter(function (p) { return !lu[baseIndex(m, p)]; })[0];
        if (next) { lu[baseIndex(m, next)] = id; save(); }
      } else {                                      // record an action for a bench player
        I.sel = I.sel === id ? null : id; I.skill = null;
      }
    }
  };

  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-act]');
    if (!el || !ACTIONS[el.dataset.act] || !window.__vs) return;
    var m = window.__vs.R();
    if (m) ACTIONS[el.dataset.act](m, el);
  });
})();

/* ---------- 6. Report by player (PDF) ----------
   Season totals, one line per match, and the notes of the last match the player played. */
(function () {
  'use strict';

  var TXT = {
    fr: { title: 'Rapport joueur', block: 'Rapport par joueur', hint: 'Touchez un joueur pour télécharger son rapport PDF.',
      btn: 'Rapport PDF', season: 'Saison', perMatch: 'Match par match', played: 'Matchs joués', att: 'Attaque', attPts: 'Points en attaque', rec: 'Réception', bySkill: 'Par geste (saison)', total: 'Total', aces: 'Aces', errs: 'Fautes', acePct: '% aces', errPct: '% fautes', eff: 'Efficacité', perf: 'Parfaites', posPct: '% positives', avg: 'Moyenne /3', kills: 'Points', blocked: 'Contrées', killPct: '% points', pts: 'Points', touch: 'Touches', good: 'Réussies', goodPct: '% réussies', exc: 'Excellentes', excPct: '% excellentes', notes: 'Dernier match', none: 'Pas encore de données pour ce joueur.' },
    ar: { title: 'تقرير اللاعب', block: 'تقرير لكل لاعب', hint: 'المس لاعبًا لتحميل تقريره PDF.',
      btn: 'تقرير PDF', season: 'الموسم', perMatch: 'مباراة بمباراة', played: 'المباريات', att: 'الهجوم', attPts: 'نقاط الهجوم', rec: 'الاستقبال', bySkill: 'حسب المهارة (الموسم)', total: 'المجموع', aces: 'إرسال ساحق', errs: 'أخطاء', acePct: '% إرسال ساحق', errPct: '% أخطاء', eff: 'الفعالية', perf: 'مثالية', posPct: '% إيجابية', avg: 'المعدل /3', kills: 'نقاط', blocked: 'مصدودة', killPct: '% نقاط', pts: 'نقاط', touch: 'لمسات', good: 'ناجحة', goodPct: '% ناجحة', exc: 'ممتازة', excPct: '% ممتازة', notes: 'آخر مباراة', none: 'لا توجد بيانات لهذا اللاعب بعد.' },
    en: { title: 'Player report', block: 'Report by player', hint: 'Tap a player to download their PDF report.',
      btn: 'PDF report', season: 'Season', perMatch: 'Match by match', played: 'Matches played', att: 'Attack', attPts: 'Attack points', rec: 'Reception', bySkill: 'By skill (season)', total: 'Total', aces: 'Aces', errs: 'Errors', acePct: 'Ace %', errPct: 'Error %', eff: 'Efficiency', perf: 'Perfect', posPct: 'Positive %', avg: 'Average /3', kills: 'Points', blocked: 'Blocked', killPct: 'Kill %', pts: 'Points', touch: 'Touches', good: 'Good', goodPct: 'Good %', exc: 'Excellent', excPct: 'Excellent %', notes: 'Last match', none: 'No data for this player yet.' }
  };
  function T() { return TXT[window.__vs.f()] || TXT.fr; }

  window.__vsPlayerReports = function () {
    var V = window.__vs, t = T();
    var players = V.o.players.slice().sort(function (a, b) { return (a.number || 99) - (b.number || 99); });
    return '<section class="panel"><h3>' + V.L.team + ' ' + t.block + '</h3><p class="muted vs-hint">' + t.hint + '</p>' +
      '<div class="vs-bench">' + players.map(function (pl) {
        return '<button class="rchip" data-act="vsPlayerPdf" data-id="' + pl.id + '"><b>' + V.P(pl.number || '') + '</b> ' + V.P(V.B(pl.name)) + '</button>';
      }).join('') + '</div></section>';
  };

  window.__vsPlayerBtn = function (id) {
    return '<button class="ghost wide vs-pdf" data-act="vsPlayerPdf" data-id="' + id + '">' + window.__vs.L.share + ' ' + T().btn + '</button>';
  };

  function playerHtml(id) {
    var V = window.__vs, p = V.p, P = V.P, t = T(), pl = V.z(id);
    var matches = V.o.matches.slice().sort(function (a, b) { return (a.date || '').localeCompare(b.date || ''); });
    var rows = [], last = null;
    matches.forEach(function (m) {
      var d = V.O(m).players[id];
      if (!d) return;
      rows.push({ m: m, d: d, r: V.S(m) });
      last = m;
    });
    var season = V.ee(V.o.matches).players[id];

    var tile = function (k, v) { return '<div class="kpi"><small>' + k + '</small><b>' + v + '</b></div>'; };
    var bal = function (n) { return (n > 0 ? '+' : '') + n; };
    var tiles = season ? '<div class="kpis">' +
      tile(t.played, season.matches) + tile(p('pts'), season.points) + tile(p('err'), season.errors) +
      tile(p('bal'), bal(season.balance)) + tile(p('ace'), season.serve.ace) + tile(t.attPts, season.att.kill) +
      tile(p('eff'), V.k(season.att.eff, 'pct')) + tile(t.rec + ' (/3)', V.k(season.rec.avg, 'num')) +
      tile(p('B'), season.blk.pts) + tile('★', season.rating) + '</div>' : '<p>' + t.none + '</p>';

    var table = rows.length ? '<table><tr><th>' + p('date') + '</th><th>' + p('opponent') + '</th><th></th><th>' + p('pts') + '</th><th>' + p('err') +
      '</th><th>' + p('bal') + '</th><th>' + p('ace') + '</th><th>' + t.att + '</th><th>' + p('eff') + '</th><th>' + t.rec + '</th><th>' + p('B') + '</th><th>★</th></tr>' +
      rows.map(function (x) {
        var d = x.d, r = x.r;
        return '<tr><td>' + P(x.m.date) + '</td><td>' + V.V(x.m.opponent, 22) + ' ' + P(x.m.opponent) + '</td><td><b>' + r.setsUs + '–' + r.setsThem + '</b></td>' +
          '<td><b>' + d.points + '</b></td><td>' + d.errors + '</td><td class="' + (d.balance >= 0 ? 'pos' : 'neg') + '">' + bal(d.balance) + '</td>' +
          '<td>' + d.serve.ace + '</td><td>' + d.att.kill + '/' + d.att.tot + '</td><td>' + V.k(d.att.eff, 'pct') + '</td><td>' + V.k(d.rec.avg, 'num') +
          '</td><td>' + d.blk.pts + '</td><td><b>' + d.rating + '</b></td></tr>';
      }).join('') + '</table>' : '';

    var skills = '';
    if (season) {
      var pct = function (x) { return V.k(x, 'pct'); }, num = function (x) { return V.k(x, 'num'); };
      var ic = window.__vsIcons.tt, d = season;
      var card = function (code, rows) {
        return '<div class="vs-sk"><h4>' + ic[code] + ' ' + P(p(code)) + '</h4>' +
          rows.map(function (r) { return '<div class="vs-skr"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('') + '</div>';
      };
      skills = '<section class="panel"><h3>' + t.bySkill + '</h3><div class="vs-skills">' +
        card('S', [[t.total, d.serve.tot], [t.aces, d.serve.ace], [t.errs, d.serve.err], [t.acePct, pct(d.serve.acePct)], [t.errPct, pct(d.serve.errPct)], [t.eff, pct(d.serve.eff)]]) +
        card('R', [[t.total, d.rec.tot], [t.perf, d.rec.perf], [t.errs, d.rec.err], [t.posPct, pct(d.rec.posPct)], [t.errPct, pct(d.rec.errPct)], [t.avg, num(d.rec.avg)]]) +
        card('A', [[t.total, d.att.tot], [t.kills, d.att.kill], [t.errs, d.att.err], [t.blocked, d.att.blocked], [t.killPct, pct(d.att.killPct)], [t.eff, pct(d.att.eff)]]) +
        card('B', [[t.total, d.blk.tot], [t.pts, d.blk.pts], [t.touch, d.blk.touch], [t.errs, d.blk.err]]) +
        card('D', [[t.total, d.dig.tot], [t.good, d.dig.ok], [t.errs, d.dig.err], [t.goodPct, pct(d.dig.okPct)]]) +
        card('E', [[t.total, d.set.tot], [t.exc, d.set.exc], [t.errs, d.set.err], [t.excPct, pct(d.set.excPct)]]) +
        '</div></section>';
    }

    var notes = '';
    if (last) {
      var card = (V.j(last, V.o.players, V.o.teamName).cards || []).filter(function (c) { return c.name === pl.name; })[0];
      if (card && card.notes && card.notes.length) {
        notes = '<section class="panel"><h3>' + t.notes + ' · ' + P(last.opponent) + ' · ' + P(last.date) + '</h3><ul>' +
          card.notes.map(function (n) { return '<li>' + P(n) + '</li>'; }).join('') + '</ul></section>';
      }
    }

    var lang = V.f();
    var css = V.css + '.badge{display:inline-flex;align-items:center;justify-content:center;border-radius:50%;object-fit:contain;vertical-align:middle;margin:0 6px;font-weight:700}' +
      '.kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.kpi{border:1px solid #e2e2dc;border-radius:10px;padding:8px 10px;display:flex;flex-direction:column}.kpi small{color:#666}.kpi b{font-size:18px}' +
      '.vs-skills{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.vs-sk{border:1px solid #e2e2dc;border-radius:10px;padding:10px 12px}' +
      '.vs-sk h4{margin:0 0 6px;font-size:14px;display:flex;align-items:center;gap:6px}.vs-sk h4 svg{width:16px;height:16px}' +
      '.vs-skr{display:flex;justify-content:space-between;font-size:12.5px;padding:2px 0;border-bottom:1px dashed #eee}.vs-skr span{color:#555}' +
      'table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:6px 4px;border-bottom:1px solid #e6e6e0;text-align:start}th{color:#666;font-weight:600}';
    return '<!doctype html><html lang="' + lang + '" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') + '"><head><meta charset="utf-8"><title>' + P(t.title) + '</title><style>' + css + '</style></head><body class="export">' +
      '<div class="board-x"><b>' + V.V(V.o.teamName, 48) + P(V.o.teamName) + '</b><span>#' + P(pl.number || '') + '</span><b>' + P(pl.name) + '</b></div>' +
      '<section class="panel rep-head"><h2>' + t.title + '</h2><p class="muted">' + P(pl.name) + (pl.position ? ' · ' + P(p('pos_' + pl.position)) : '') + '</p></section>' +
      '<section class="panel"><h3>' + t.season + '</h3>' + tiles + '</section>' + skills +
      (table ? '<section class="panel"><h3>' + t.perMatch + '</h3>' + table + '</section>' : '') + notes +
      '<p class="muted center">Volley Stats IA</p></body></html>';
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-act="vsPlayerPdf"]');
    if (!el || !window.__vs) return;
    var V = window.__vs, pl = V.z(el.dataset.id);
    if (!pl) return;
    var name = 'Joueur_' + String(pl.name).replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '_') + '_' + new Date().toISOString().slice(0, 10) + '.pdf';
    window.__vsPdf(playerHtml(pl.id), name, V.H, V.f());
  });
})();

/* ---------- 7. Guide on first start ----------
   Opens once after the first install (and once after the update to 1.1.x).
   Settings has a button to open it again. */
(function () {
  'use strict';

  var KEY = 'vsGuideDone';

  var UI = {
    fr: { skip: 'Passer', back: 'Retour', next: 'Suivant', start: 'Commencer', open: 'Guide d’utilisation', step: 'Étape {n} sur {t}' },
    ar: { skip: 'تخطي', back: 'رجوع', next: 'التالي', start: 'ابدأ', open: 'دليل الاستخدام', step: 'الخطوة {n} من {t}' },
    en: { skip: 'Skip', back: 'Back', next: 'Next', start: 'Start', open: 'User guide', step: 'Step {n} of {t}' }
  };

  // icon: key of window.__vsIcons.L or .tt
  var STEPS = {
    fr: [
      { icon: 'ball', title: 'Bienvenue dans Volley Stats IA',
        lines: ['Notez chaque action du match sur le téléphone.', 'L’application calcule les statistiques et écrit le rapport.', 'Tout reste sur le téléphone. Internet n’est pas nécessaire.', 'Choisissez d’abord votre langue :'], lang: true },
      { icon: 'team', title: '1. Préparez votre équipe',
        lines: ['Ouvrez l’onglet « Équipe » en bas.', 'Touchez + pour ajouter un joueur : nom, numéro et poste.', 'Touchez un joueur pour le modifier.', 'Dans « Réglages », changez le nom et le logo de l’équipe.'] },
      { icon: 'plus', title: '2. Créez un match',
        lines: ['Sur l’accueil, touchez « Nouveau match ».', 'Cherchez l’adversaire. Les clubs de la ligue ont leur logo.', 'Choisissez le format (3 ou 5 sets) et l’équipe qui sert.', 'Gardez seulement les joueurs présents, puis touchez « Commencer ».'] },
      { icon: 'swap', title: '3. Placez les 6 joueurs sur le terrain',
        lines: ['Touchez une place vide, puis un joueur en dessous.', 'Les places suivent les positions 1 à 6 du volley.', 'Touchez deux places pour échanger deux joueurs.', 'Touchez « Terminé » quand les 6 places sont prises.'] },
      { icon: 'A', title: '4. Notez une action',
        lines: ['Touchez le joueur sur le terrain.', 'Choisissez le geste : Service, Réception, Attaque, Contre, Défense ou Passe.', 'Choisissez le résultat (voir ci-dessous).', 'Le score change tout seul.'], codes: ['parfait ou point', 'bon', 'faible', 'contré ou renvoyé', 'faute'] },
      { icon: 'undo', title: '5. Les boutons rapides',
        lines: ['Le score vient des actions des joueurs.', 'Pour un point sans joueur, touchez « Point sans joueur… » : « +1 Faute adverse » ou « +1 Point adverse ».', 'La flèche annule la dernière action.', 'Touchez une ligne de l’historique pour la supprimer.'] },
      { icon: 'rotate', title: '6. Rotation et changements',
        lines: ['Quand nous reprenons le service, l’équipe tourne toute seule.', 'Le bouton « Rotation » corrige la rotation si besoin.', 'Changement : touchez le joueur qui sort, puis « Changer », puis le remplaçant.', 'Chaque set garde sa composition. Le set suivant reprend la dernière.'] },
      { icon: 'chart', title: '7. Statistiques et rapport',
        lines: ['L’onglet « Stats » montre les chiffres par set et par joueur.', 'L’onglet « Rapport » montre le résumé, les points forts et les points faibles.', '« Télécharger le PDF » crée le rapport du match.', 'Dans le menu de partage, choisissez WhatsApp pour l’envoyer.'] },
      { icon: 'share', title: '8. Rapport par joueur',
        lines: ['Ouvrez « Saison » et touchez un joueur.', 'Ou ouvrez la fiche du joueur dans « Équipe » et touchez « Rapport PDF ».', 'Le PDF montre la saison, chaque geste et chaque match.'] },
      { icon: 'spark', title: '9. Analyse par IA',
        lines: ['Dans « Réglages », téléchargez le modèle IA une seule fois (environ 400 Mo, en Wi-Fi).', 'Ensuite, dans « Rapport », touchez « Utiliser l’IA ».', 'L’IA écrit un court rapport d’entraîneur dans la langue de l’application.', 'Elle fonctionne sans internet.'] },
      { icon: 'cog', title: 'C’est prêt',
        lines: ['Pensez à « Exporter les données » dans « Réglages » pour garder une copie.', 'Ce guide reste disponible dans « Réglages ».', 'Bon match !'] }
    ],
    ar: [
      { icon: 'ball', title: 'مرحبًا بك في Volley Stats IA',
        lines: ['سجّل كل حركة في المباراة على الهاتف.', 'يحسب التطبيق الإحصائيات ويكتب التقرير.', 'كل البيانات تبقى على الهاتف. لا حاجة إلى الإنترنت.', 'اختر لغتك أولًا:'], lang: true },
      { icon: 'team', title: '1. جهّز فريقك',
        lines: ['افتح تبويب «الفريق» في الأسفل.', 'المس + لإضافة لاعب: الاسم والرقم والمركز.', 'المس لاعبًا لتعديله.', 'من «الإعدادات» غيّر اسم الفريق وشعاره.'] },
      { icon: 'plus', title: '2. أنشئ مباراة',
        lines: ['في الصفحة الرئيسية المس «مباراة جديدة».', 'ابحث عن المنافس. أندية البطولة لها شعارها.', 'اختر النظام (3 أو 5 أشواط) والفريق الذي يرسل أولًا.', 'أبقِ اللاعبين الحاضرين فقط، ثم المس «ابدأ».'] },
      { icon: 'swap', title: '3. ضع اللاعبين الستة في الملعب',
        lines: ['المس مركزًا فارغًا، ثم لاعبًا من القائمة تحته.', 'المراكز تتبع أرقام 1 إلى 6 في الكرة الطائرة.', 'المس مركزين لتبديل لاعبين.', 'المس «تم» عندما تمتلئ المراكز الستة.'] },
      { icon: 'A', title: '4. سجّل حركة',
        lines: ['المس اللاعب في الملعب.', 'اختر المهارة: إرسال، استقبال، هجوم، صد، دفاع أو تمرير.', 'اختر النتيجة (انظر أدناه).', 'تتغير النتيجة تلقائيًا.'], codes: ['مثالي أو نقطة', 'جيد', 'ضعيف', 'مصدود أو مردود', 'خطأ'] },
      { icon: 'undo', title: '5. الأزرار السريعة',
        lines: ['النتيجة تأتي من حركات اللاعبين.', 'لنقطة بدون لاعب، المس «نقطة بدون لاعب…»: «+1 خطأ المنافس» أو «+1 نقطة للمنافس».', 'السهم يلغي آخر حركة.', 'المس سطرًا في السجل لحذفه.'] },
      { icon: 'rotate', title: '6. الدوران والتبديلات',
        lines: ['عندما نستعيد الإرسال يدور الفريق تلقائيًا.', 'زر «دوران» يصحح الدوران عند الحاجة.', 'التبديل: المس اللاعب الخارج، ثم «تبديل»، ثم البديل.', 'لكل شوط تشكيلته. الشوط التالي يبدأ بآخر تشكيلة.'] },
      { icon: 'chart', title: '7. الإحصائيات والتقرير',
        lines: ['تبويب «الإحصائيات» يعرض الأرقام لكل شوط ولكل لاعب.', 'تبويب «التقرير» يعرض الملخص ونقاط القوة ونقاط الضعف.', '«تحميل التقرير PDF» ينشئ تقرير المباراة.', 'في قائمة المشاركة اختر واتساب لإرساله.'] },
      { icon: 'share', title: '8. تقرير لكل لاعب',
        lines: ['افتح «الموسم» والمس لاعبًا.', 'أو افتح بطاقة اللاعب في «الفريق» والمس «تقرير PDF».', 'يعرض الملف الموسم وكل مهارة وكل مباراة.'] },
      { icon: 'spark', title: '9. التحليل بالذكاء الاصطناعي',
        lines: ['من «الإعدادات» حمّل نموذج الذكاء الاصطناعي مرة واحدة (حوالي 400 ميغابايت، عبر Wi-Fi).', 'بعد ذلك، في «التقرير»، المس «استخدم الذكاء الاصطناعي».', 'يكتب تقريرًا قصيرًا للمدرب بلغة التطبيق.', 'يعمل بدون إنترنت.'] },
      { icon: 'cog', title: 'كل شيء جاهز',
        lines: ['استعمل «تصدير البيانات» في «الإعدادات» للاحتفاظ بنسخة.', 'هذا الدليل موجود دائمًا في «الإعدادات».', 'مباراة موفقة!'] }
    ],
    en: [
      { icon: 'ball', title: 'Welcome to Volley Stats AI',
        lines: ['Record every action of the match on your phone.', 'The app counts the stats and writes the report.', 'Everything stays on the phone. You do not need internet.', 'First, choose your language:'], lang: true },
      { icon: 'team', title: '1. Set up your team',
        lines: ['Open the "Team" tab at the bottom.', 'Tap + to add a player: name, number and position.', 'Tap a player to edit them.', 'In "Settings", change the team name and logo.'] },
      { icon: 'plus', title: '2. Create a match',
        lines: ['On the home screen, tap "New match".', 'Search for the opponent. League clubs show their logo.', 'Choose the format (3 or 5 sets) and the team that serves first.', 'Keep only the players who are there, then tap "Start".'] },
      { icon: 'swap', title: '3. Put the 6 players on the court',
        lines: ['Tap an empty position, then a player below.', 'The positions follow volleyball positions 1 to 6.', 'Tap two positions to swap two players.', 'Tap "Done" when all 6 positions are full.'] },
      { icon: 'A', title: '4. Record an action',
        lines: ['Tap the player on the court.', 'Choose the skill: Serve, Reception, Attack, Block, Defence or Set.', 'Choose the result (see below).', 'The score changes by itself.'], codes: ['perfect or point', 'good', 'poor', 'blocked or returned', 'error'] },
      { icon: 'undo', title: '5. Quick buttons',
        lines: ['The score comes from player actions.', 'For a point with no player, tap "Point without player…": "+1 Opponent error" or "+1 Opponent point".', 'The arrow cancels the last action.', 'Tap a line in the history to delete it.'] },
      { icon: 'rotate', title: '6. Rotation and subs',
        lines: ['When we win back the serve, the team rotates by itself.', 'The "Rotate" button corrects the rotation if needed.', 'Sub: tap the player who goes out, then "Sub", then the player who comes in.', 'Each set keeps its line-up. The next set starts with the last one.'] },
      { icon: 'chart', title: '7. Stats and report',
        lines: ['The "Stats" tab shows the numbers per set and per player.', 'The "Report" tab shows the summary, strong points and weak points.', '"Download PDF" makes the match report.', 'In the share menu, choose WhatsApp to send it.'] },
      { icon: 'share', title: '8. Report by player',
        lines: ['Open "Season" and tap a player.', 'Or open the player card in "Team" and tap "PDF report".', 'The PDF shows the season, each skill and each match.'] },
      { icon: 'spark', title: '9. AI analysis',
        lines: ['In "Settings", download the AI model one time (about 400 MB, on Wi-Fi).', 'Then, in "Report", tap "Use AI".', 'The AI writes a short coach report in the app language.', 'It works without internet.'] },
      { icon: 'cog', title: 'You are ready',
        lines: ['Use "Export data" in "Settings" to keep a copy.', 'You can open this guide again from "Settings".', 'Have a good match!'] }
    ]
  };

  var state = { open: false, i: 0 };

  function lang() { return (window.__vs && window.__vs.f()) || 'fr'; }
  function esc(x) { return window.__vs ? window.__vs.P(x) : String(x); }
  function icon(k) { var I = window.__vsIcons; return I.L[k] || I.tt[k] || ''; }

  function render() {
    var el = document.getElementById('vs-guide');
    if (!state.open) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'vs-guide';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      document.body.appendChild(el);
    }
    var L = lang(), steps = STEPS[L] || STEPS.fr, u = UI[L] || UI.fr, st = steps[state.i], last = state.i === steps.length - 1;
    el.setAttribute('dir', L === 'ar' ? 'rtl' : 'ltr');
    el.setAttribute('aria-label', st.title);
    el.innerHTML =
      '<div class="vs-g-top"><span>' + u.step.replace('{n}', state.i + 1).replace('{t}', steps.length) + '</span>' +
        (last ? '' : '<button class="vs-g-skip" data-g="skip">' + u.skip + '</button>') + '</div>' +
      '<div class="vs-g-bar"><i style="width:' + Math.round((state.i + 1) / steps.length * 100) + '%"></i></div>' +
      '<div class="vs-g-body">' +
        '<div class="vs-g-icon">' + icon(st.icon) + '</div>' +
        '<h2>' + esc(st.title) + '</h2>' +
        '<ul>' + st.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
        (st.codes ? '<div class="vs-g-codes">' + ['#', '+', '-', '/', '='].map(function (c, k) {
          return '<div><b class="c' + k + '">' + c + '</b><span>' + esc(st.codes[k]) + '</span></div>';
        }).join('') + '</div>' : '') +
        (st.lang ? '<div class="vs-g-langs">' + [['fr', 'Français'], ['ar', 'العربية'], ['en', 'English']].map(function (x) {
          return '<button data-g="lang" data-v="' + x[0] + '" class="' + (L === x[0] ? 'on' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div>' : '') +
      '</div>' +
      '<div class="vs-g-nav">' +
        (state.i ? '<button class="ghost" data-g="back">' + u.back + '</button>' : '<span></span>') +
        '<button class="pill-btn" data-g="next">' + (last ? u.start : u.next) + '</button>' +
      '</div>';
    var main = el.querySelector('[data-g="next"]');
    if (main) main.focus({ preventScroll: true });
  }

  function close() {
    state.open = false;
    try { localStorage.setItem(KEY, '1'); } catch (e) { /* storage full or blocked: guide shows again next time */ }
    render();
  }

  window.__vsGuideOpen = function () { state.open = true; state.i = 0; render(); };

  window.__vsGuideBtn = function () {
    return '<button class="ghost wide vs-pdf" data-g="open">' + icon('spark') + ' ' + (UI[lang()] || UI.fr).open + '</button>';
  };

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-g]');
    if (!b) return;
    var steps = STEPS[lang()] || STEPS.fr, g = b.dataset.g;
    if (g === 'open') { window.__vsGuideOpen(); return; }
    if (g === 'skip') return close();
    if (g === 'back') { state.i = Math.max(0, state.i - 1); return render(); }
    if (g === 'next') { if (state.i >= steps.length - 1) return close(); state.i++; return render(); }
    if (g === 'lang') {
      var V = window.__vs;
      V.o.lang = b.dataset.v; V.s(); V.d(b.dataset.v); V.X();
      return render();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (!state.open) return;
    if (e.key === 'Escape') close();
  });
  // Android back button closes the guide
  document.addEventListener('backbutton', function () { if (state.open) close(); }, true);

  window.addEventListener('load', function () {
    var done = false;
    try { done = localStorage.getItem(KEY) === '1'; } catch (e) { done = false; }
    if (!done) setTimeout(window.__vsGuideOpen, 750);
  });
})();

/* ---------- 8. Coach extras ----------
   a) Rotation analysis: points won and lost in each rotation (Stats tab and match PDF).
   b) Run alert: the opponent wins 3 points or more in a row -> suggest a time-out.
   c) Keep the screen on during a match.
   d) Score card picture (1080 x 1350) to share on WhatsApp or Instagram. */
(function () {
  'use strict';

  var TXT = {
    fr: { rot: 'Analyse des rotations', rotHint: 'R1 = rotation de départ du set. La rotation change quand nous reprenons le service.',
      r: 'Rotation', won: 'Gagnés', lost: 'Perdus', so: 'Side-out', bp: 'Break', server: 'au service', best: 'Meilleure', worst: 'À travailler',
      run: 'L’adversaire a gagné {n} points de suite.', runTip: 'Pensez au temps mort.', ok: 'OK',
      card: 'Image du score', making: '⏳ Création de l’image…', done: '✓ Image prête', fail: '✗ Image impossible : ',
      win: 'VICTOIRE', loss: 'DÉFAITE', live: 'EN COURS', mvp: 'Joueur du match', pts: 'pts', sets: 'Sets' },
    ar: { rot: 'تحليل الدورانات', rotHint: 'R1 = دوران بداية الشوط. يتغير الدوران عندما نستعيد الإرسال.',
      r: 'الدوران', won: 'ربح', lost: 'خسارة', so: 'كسب الإرسال', bp: 'نقاط على إرسالنا', server: 'يرسل', best: 'الأفضل', worst: 'للتحسين',
      run: 'سجّل المنافس {n} نقاط متتالية.', runTip: 'فكّر في وقت مستقطع.', ok: 'حسنًا',
      card: 'صورة النتيجة', making: '⏳ جارٍ إنشاء الصورة…', done: '✓ الصورة جاهزة', fail: '✗ تعذّر إنشاء الصورة: ',
      win: 'فوز', loss: 'هزيمة', live: 'جارية', mvp: 'أفضل لاعب', pts: 'نقاط', sets: 'الأشواط' },
    en: { rot: 'Rotation analysis', rotHint: 'R1 = starting rotation of the set. The rotation changes when we win back the serve.',
      r: 'Rotation', won: 'Won', lost: 'Lost', so: 'Side-out', bp: 'Break', server: 'serving', best: 'Best', worst: 'To work on',
      run: 'The opponent won {n} points in a row.', runTip: 'Think about a time-out.', ok: 'OK',
      card: 'Score picture', making: '⏳ Making the picture…', done: '✓ Picture ready', fail: '✗ Could not make the picture: ',
      win: 'WIN', loss: 'LOSS', live: 'LIVE', mvp: 'Player of the match', pts: 'pts', sets: 'Sets' }
  };
  function T() { return TXT[window.__vs.f()] || TXT.fr; }
  function pct(a, b) { return b ? Math.round(a / b * 100) + '%' : '—'; }

  /* a) rotation analysis */
  function rotations(m) {
    var V = window.__vs, st = V.S(m), rows = [];
    for (var r = 0; r < 6; r++) rows.push({ won: 0, lost: 0, soT: 0, soW: 0, bpT: 0, bpW: 0, servers: {} });
    st.sets.forEach(function (set) {
      var rot = 0, raw = m.sets[set.idx] || {}, lu = Array.isArray(raw.lineup) ? raw.lineup : null;
      st.rallies.filter(function (x) { return x.set === set.idx; }).forEach(function (x) {
        var row = rows[rot % 6];
        if (lu && lu[rot % 6]) row.servers[lu[rot % 6]] = 1;
        if (x.winner === 'us') row.won++; else row.lost++;
        if (x.serving === 'us') { row.bpT++; if (x.winner === 'us') row.bpW++; }
        else { row.soT++; if (x.winner === 'us') row.soW++; }
        if (x.winner === 'us' && x.serving !== 'us') rot++;
      });
    });
    return rows;
  }

  window.__vsRotStats = function (m, forPdf) {
    var V = window.__vs, t = T(), rows = rotations(m);
    var total = rows.reduce(function (a, r) { return a + r.won + r.lost; }, 0);
    if (!total) return '';
    var used = rows.map(function (r, i) { return { i: i, d: r.won - r.lost, n: r.won + r.lost }; }).filter(function (x) { return x.n; });
    var best = used.slice().sort(function (a, b) { return b.d - a.d; })[0], worst = used.slice().sort(function (a, b) { return a.d - b.d; })[0];
    var maxN = Math.max.apply(null, rows.map(function (r) { return r.won + r.lost; })) || 1;
    var body = rows.map(function (r, i) {
      if (!(r.won + r.lost)) return '';
      var ids = Object.keys(r.servers), srv = ids.length === 1 && V.z(ids[0]);
      var tag = best && i === best.i && best.d > 0 ? ' <em class="vs-rt good">' + t.best + '</em>' : (worst && i === worst.i && worst.d < 0 ? ' <em class="vs-rt bad">' + t.worst + '</em>' : '');
      var d = r.won - r.lost, w = Math.round((r.won + r.lost) / maxN * 100), g = r.won + r.lost ? Math.round(r.won / (r.won + r.lost) * 100) : 0;
      return '<tr><td><b>R' + (i + 1) + '</b>' + (srv ? ' <small>#' + V.P(srv.number) + ' ' + t.server + '</small>' : '') + tag +
        '<div class="vs-rbar" style="width:' + w + '%"><i style="width:' + g + '%"></i></div></td>' +
        '<td><b>' + r.won + '–' + r.lost + '</b></td><td class="' + (d >= 0 ? 'pos' : 'neg') + '">' + (d > 0 ? '+' : '') + d + '</td>' +
        '<td>' + pct(r.soW, r.soT) + '</td><td>' + pct(r.bpW, r.bpT) + '</td></tr>';
    }).join('');
    var css = forPdf ? '<style>.vs-rot table{width:100%;border-collapse:collapse;font-size:13px}.vs-rot td,.vs-rot th{padding:7px 6px;border-bottom:1px solid #e6e6e0;text-align:start}' +
      '.vs-rbar{height:5px;background:#f0d9d7;border-radius:3px;margin-top:5px}.vs-rbar i{display:block;height:100%;background:#2a8a4a;border-radius:3px}' +
      '.vs-rt{font-style:normal;font-size:11px;font-weight:700;padding:2px 6px;border-radius:6px;margin:0 4px}.vs-rt.good{background:#dff3e6;color:#1d7a40}.vs-rt.bad{background:#fbe3e1;color:#b3261e}.vs-rot small{color:#666}</style>' : '';
    return css + '<section class="panel vs-rot"><h3>' + t.rot + '</h3><p class="muted vs-hint">' + t.rotHint + '</p>' +
      '<div class="tablewrap"><table><tr><th>' + t.r + '</th><th>' + t.pts + '</th><th>+/-</th><th>' + t.so + '</th><th>' + t.bp + '</th></tr>' + body + '</table></div></section>';
  };

  /* b) run alert */
  var lastAlert = '';
  window.__vsRunAlert = function (m) {
    var V = window.__vs, I = V.I, st = V.S(m), idx = st.sets.length - 1, set = st.sets[idx];
    if (!set || set.done) return '';
    var list = st.rallies.filter(function (x) { return x.set === idx; }), n = 0;
    for (var i = list.length - 1; i >= 0 && list[i].winner === 'them'; i--) n++;
    if (n < 3) return '';
    var key = m.id + ':' + idx + ':' + (list.length - n);
    if (I.vsRunHide === key) return '';
    if (lastAlert !== key + ':' + n && n === 3 && navigator.vibrate) navigator.vibrate([60, 60, 60]);
    lastAlert = key + ':' + n;
    var t = T();
    return '<div class="vs-run" role="status"><div><b>' + t.run.replace('{n}', n) + '</b><span>' + t.runTip + '</span></div>' +
      '<button class="ghost vs-btn" data-act="vsRunOk" data-v="' + key + '">' + t.ok + '</button></div>';
  };
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-act="vsRunOk"]');
    if (el && window.__vs) window.__vs.I.vsRunHide = el.dataset.v;
  });

  /* c) keep the screen on during a match (Wake Lock API, supported by the Android WebView) */
  var lock = null;
  setInterval(function () {
    var V = window.__vs, want = !!(V && V.I.view === 'match' && document.visibilityState === 'visible');
    if (want && !lock && navigator.wakeLock) {
      navigator.wakeLock.request('screen').then(function (l) { lock = l; l.addEventListener('release', function () { lock = null; }); }).catch(function () { /* not allowed: no problem */ });
    } else if (!want && lock) { lock.release().catch(function () {}); lock = null; }
  }, 2000);

  /* d) score card picture */
  window.__vsCardBtn = function () {
    return '<button class="ghost wide vs-pdf" data-act="vsCard">' + window.__vs.L.img + ' ' + T().card + '</button>';
  };

  function loadImg(src) {
    return new Promise(function (ok) {
      if (!src) return ok(null);
      var im = new Image();
      im.onload = function () { ok(im); };
      im.onerror = function () { ok(null); };
      im.src = src;
    });
  }

  function initials(name) {
    var stop = /^(de|du|des|la|le|d|l|et|club|sportif|sportive|sports|sport|association)$/i;
    var w = String(name).replace(/['’]/g, ' ').split(/\s+/).filter(Boolean), k = w.filter(function (x) { return !stop.test(x); });
    return (k.length ? k : w).slice(0, 3).map(function (x) { return x[0].toUpperCase(); }).join('');
  }

  // Draw the text on one line; make the font smaller until it fits in maxW.
  function fitText(ctx, text, x, y, maxW, size, weight) {
    var s = size;
    do { ctx.font = weight + ' ' + s + 'px ' + FONT; s -= 2; } while (ctx.measureText(text).width > maxW && s > 16);
    ctx.fillText(text, x, y);
  }
  // Two lines at most, split at a space near the middle.
  function teamName(ctx, text, x, y, maxW) {
    ctx.font = '700 38px ' + FONT;
    if (ctx.measureText(text).width <= maxW) { ctx.fillText(text, x, y); return; }
    var words = text.split(' '), best = 1, bestD = 1e9;
    for (var i = 1; i < words.length; i++) {
      var d = Math.abs(ctx.measureText(words.slice(0, i).join(' ')).width - ctx.measureText(words.slice(i).join(' ')).width);
      if (d < bestD) { bestD = d; best = i; }
    }
    fitText(ctx, words.slice(0, best).join(' '), x, y, maxW, 38, '700');
    fitText(ctx, words.slice(best).join(' '), x, y + 46, maxW, 38, '700');
  }

  var FONT = '"Inter Variable", "Cairo", Roboto, "Segoe UI", "Noto Sans Arabic", Arial, sans-serif';

  async function drawCard(m) {
    var V = window.__vs, t = T(), st = V.S(m), rep = V.j(m, V.o.players, V.o.teamName), rtl = V.f() === 'ar';
    var W = 1080, H = 1350, c = document.createElement('canvas');
    c.width = W; c.height = H;
    var ctx = c.getContext('2d');
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    ctx.direction = rtl ? 'rtl' : 'ltr';

    // background and court
    var g = ctx.createRadialGradient(W / 2, H * .35, 40, W / 2, H * .35, H * .9);
    g.addColorStop(0, '#15402e'); g.addColorStop(.55, '#0b1a12'); g.addColorStop(1, '#070b09');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 3; ctx.strokeRect(150, 80, W - 300, H - 160);
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(60, H / 2); ctx.lineTo(W - 60, H / 2); ctx.stroke();

    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    // competition and date
    ctx.fillStyle = 'rgba(244,244,242,.6)';
    fitText(ctx, [m.competition, m.date].filter(Boolean).join('  ·  '), W / 2, 125, 760, 30, '500');

    // result badge
    var res = st.finished ? (st.winner === 'us' ? t.win : t.loss) : t.live;
    var col = st.finished ? (st.winner === 'us' ? '#38c172' : '#ff5a52') : '#ffb02e';
    ctx.font = '800 34px ' + FONT;
    var bw = ctx.measureText(res).width + 70;
    ctx.fillStyle = col; roundRect(ctx, W / 2 - bw / 2, 155, bw, 64, 14); ctx.fill();
    ctx.fillStyle = '#0b0b0c'; ctx.fillText(res, W / 2, 200);

    // logos and names
    // Arabic reads right to left: our team goes on the right side.
    var teams = rtl ? [m.opponent, V.o.teamName] : [V.o.teamName, m.opponent];
    for (var i = 0; i < 2; i++) {
      var name = teams[i], x = i === 0 ? 250 : W - 250;
      var src = (V.o.logos && V.o.logos[name]) || (window.__vsLogos || {})[name];
      var im = await loadImg(src);
      if (im) {
        var r = Math.min(220 / im.width, 220 / im.height), iw = im.width * r, ih = im.height * r;
        ctx.drawImage(im, x - iw / 2, 300 + (220 - ih) / 2, iw, ih);
      } else {
        var hue = 0; for (var k = 0; k < name.length; k++) hue = (hue * 31 + name.charCodeAt(k)) % 360;
        ctx.fillStyle = 'hsl(' + hue + ' 45% 22%)'; ctx.beginPath(); ctx.arc(x, 410, 110, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'hsl(' + hue + ' 90% 80%)'; ctx.font = '800 76px ' + FONT; ctx.fillText(initials(name), x, 437);
      }
      ctx.fillStyle = '#f4f4f2'; teamName(ctx, name, x, 580, 360);
    }

    // set score
    // numbers are drawn left to right; the left number belongs to the left team
    ctx.direction = 'ltr';
    ctx.fillStyle = '#f4f4f2'; ctx.font = '900 190px ' + FONT;
    var L = rtl ? st.setsThem : st.setsUs, R = rtl ? st.setsUs : st.setsThem;
    ctx.fillText(L + ' – ' + R, W / 2, 815);

    // points of each set
    var sets = st.sets.filter(function (s) { return s.us + s.them > 0; });
    ctx.font = '700 38px ' + FONT;
    var chips = sets.map(function (s) {
      var txt = rtl ? s.them + '–' + s.us : s.us + '–' + s.them;
      return { txt: txt, w: ctx.measureText(txt).width + 44, win: s.us > s.them };
    });
    var total = chips.reduce(function (a, ch) { return a + ch.w; }, 0) + 20 * Math.max(0, chips.length - 1), cx = W / 2 - total / 2;
    chips.forEach(function (ch) {
      ctx.fillStyle = ch.win ? 'rgba(56,193,114,.2)' : 'rgba(255,255,255,.07)'; roundRect(ctx, cx, 880, ch.w, 70, 14); ctx.fill();
      ctx.fillStyle = ch.win ? '#7ee2a6' : 'rgba(244,244,242,.75)'; ctx.fillText(ch.txt, cx + ch.w / 2, 929);
      cx += ch.w + 20;
    });

    // player of the match
    var mvp = rep.mvp && rep.mvp[0] ? rep.mvp[0].text : '';
    ctx.direction = rtl ? 'rtl' : 'ltr';
    if (mvp) {
      ctx.fillStyle = '#38c172'; ctx.font = '800 24px ' + FONT; ctx.fillText(t.mvp.toUpperCase(), W / 2, 1035);
      ctx.fillStyle = '#f4f4f2'; fitText(ctx, mvp, W / 2, 1085, 840, 32, '500');
    }

    // footer
    var crest = await loadImg('./logos/cs-hammam-lif.png');
    ctx.font = '700 28px ' + FONT;
    var label = 'Volley Stats IA', lw = ctx.measureText(label).width, fx = W / 2 - (lw + 80) / 2;
    if (crest) ctx.drawImage(crest, fx, 1215, 64, 64);
    ctx.textAlign = 'left'; ctx.direction = 'ltr'; ctx.fillStyle = '#f4f4f2'; ctx.fillText(label, fx + 80, 1258);
    return c;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  async function makeCard() {
    var V = window.__vs, m = V.R(), t = T();
    if (!m) return;
    try {
      V.H(t.making);
      var canvas = await drawCard(m);
      var name = 'Score_' + String(m.opponent).replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '_') + '_' + m.date + '.png';
      var data = canvas.toDataURL('image/png');
      var cap = window.Capacitor;
      if (cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins.Filesystem && cap.Plugins.Share) {
        var file = await cap.Plugins.Filesystem.writeFile({ path: name, data: data.split(',')[1], directory: 'CACHE' });
        try { await cap.Plugins.Share.share({ title: name, url: file.uri, dialogTitle: name }); }
        catch (err) { if (!/cancel/i.test(String(err))) throw err; }
      } else {
        var a = document.createElement('a'); a.href = data; a.download = name; a.click();
      }
      V.H(t.done);
    } catch (err) {
      console.error(err);
      V.H(t.fail + (err && err.message || err));
    }
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-act="vsCard"]');
    if (el && window.__vs) makeCard();
  });
})();

/* ---------- 9. Stats sheet (like the club's paper sheet) ----------
   One row per player. Columns: attack on reception, attack on defence, serve, reception, block, defence.
   Attack on reception = our first attack in a rally where the opponent served.
   Attack on defence = every other attack (transition). */
(function () {
  'use strict';

  var TXT = {
    fr: { title: 'Feuille de stats', hint: 'Attaque sur réception = première attaque quand l’adversaire sert. Les autres attaques comptent « sur défense ».',
      player: 'Joueur', k1: 'Attaque sur réception', k2: 'Attaque sur défense', S: 'Service', R: 'Réception', B: 'Contre', D: 'Défense',
      k1s: 'points / total', S_s: 'aces / total', R_s: 'positives / total', B_s: 'points / total', D_s: 'réussies / total',
      eff: 'eff.', err: 'f.', avg: 'moy.', team: 'Équipe' },
    ar: { title: 'ورقة الإحصائيات', hint: 'هجوم بعد الاستقبال = أول هجوم عندما يرسل المنافس. باقي الهجمات تُحسب «بعد الدفاع».',
      player: 'اللاعب', k1: 'هجوم بعد الاستقبال', k2: 'هجوم بعد الدفاع', S: 'الإرسال', R: 'الاستقبال', B: 'الصد', D: 'الدفاع',
      k1s: 'نقاط / المجموع', S_s: 'ساحق / المجموع', R_s: 'إيجابي / المجموع', B_s: 'نقاط / المجموع', D_s: 'ناجح / المجموع',
      eff: 'فعالية', err: 'خ.', avg: 'معدل', team: 'الفريق' },
    en: { title: 'Stats sheet', hint: 'Attack on reception = first attack when the opponent serves. Other attacks count as "on defence".',
      player: 'Player', k1: 'Attack on reception', k2: 'Attack on defence', S: 'Serve', R: 'Reception', B: 'Block', D: 'Defence',
      k1s: 'points / total', S_s: 'aces / total', R_s: 'positive / total', B_s: 'points / total', D_s: 'good / total',
      eff: 'eff.', err: 'err.', avg: 'avg', team: 'Team' }
  };
  function T() { return TXT[window.__vs.f()] || TXT.fr; }

  function blank() {
    var c = function () { return { tot: 0, '#': 0, '+': 0, '-': 0, '/': 0, '=': 0 }; };
    return { k1: c(), k2: c(), S: c(), R: c(), B: c(), D: c(), E: c() };
  }

  // Replays the events, set by set, to know who served each rally and which attack came first.
  function sheet(m, setFilter) {
    var V = window.__vs, out = {}, team = blank();
    (m.sets || []).forEach(function (set, idx) {
      if (setFilter != null && setFilter !== idx) return;
      var serving = set.firstServe || 'us', firstAttackDone = false;
      m.events.filter(function (e) { return e.set === idx; }).forEach(function (e) {
        if (e.pid && e.skill && /^[SRABDE]$/.test(e.skill)) {
          var key = e.skill;
          if (e.skill === 'A') { key = serving === 'them' && !firstAttackDone ? 'k1' : 'k2'; firstAttackDone = true; }
          var row = out[e.pid] || (out[e.pid] = blank());
          [row[key], team[key]].forEach(function (cell) { cell.tot++; cell[e.code] = (cell[e.code] || 0) + 1; });
        }
        var w = V.v(e);
        if (w) { serving = w; firstAttackDone = false; }   // rally over: the winner serves next
      });
    });
    return { players: out, team: team };
  }

  function pc(a, b) { return b ? Math.round(a / b * 100) + '%' : '—'; }

  function cells(r, t) {
    var att = function (c) {
      return c.tot ? '<b>' + c['#'] + '/' + c.tot + '</b><small>' + t.eff + ' ' + pc(c['#'] - c['='] - c['/'], c.tot) + '</small>' : '<span class="vs-dash">·</span>';
    };
    var simple = function (c, good, extra) {
      return c.tot ? '<b>' + good + '/' + c.tot + '</b><small>' + (extra || (c['='] + ' ' + t.err)) + '</small>' : '<span class="vs-dash">·</span>';
    };
    var rec = r.R, recAvg = rec.tot ? ((rec['#'] * 3 + rec['+'] * 2 + rec['-'] * 1 + rec['/'] * 0.5) / rec.tot).toFixed(1) : '';
    return [att(r.k1), att(r.k2),
      simple(r.S, r.S['#']),
      simple(r.R, r.R['#'] + r.R['+'], rec.tot ? t.avg + ' ' + recAvg + ' · ' + r.R['='] + ' ' + t.err : ''),
      simple(r.B, r.B['#']),
      simple(r.D, r.D['#'] + r.D['+'])];
  }

  window.__vsSheet = function (m, setFilter, forPdf) {
    var V = window.__vs, t = T(), data = sheet(m, setFilter);
    var ids = Object.keys(data.players);
    if (!ids.length) return '';
    var players = (m.roster || []).map(V.z).filter(Boolean)
      .concat(ids.filter(function (id) { return (m.roster || []).indexOf(id) < 0; }).map(V.z).filter(Boolean))
      .sort(function (a, b) { return (+a.number || 99) - (+b.number || 99); });
    var head = '<tr><th class="sticky">' + t.player + '</th>' +
      [['k1', 'k1s'], ['k2', 'k1s'], ['S', 'S_s'], ['R', 'R_s'], ['B', 'B_s'], ['D', 'D_s']].map(function (h) {
        return '<th>' + t[h[0]] + '<small>' + t[h[1]] + '</small></th>';
      }).join('') + '</tr>';
    var row = function (label, r, cls) {
      return '<tr class="' + (cls || '') + '"><td class="sticky">' + label + '</td>' + cells(r, t).map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
    };
    var body = players.map(function (p) {
      return row('<b>' + V.P(p.number || '') + '</b> ' + V.P(V.B(p.name)), data.players[p.id] || blank());
    }).join('') + row('<b>' + t.team + '</b>', data.team, 'vs-total');
    var css = forPdf ? '<style>.vs-sheet table{width:100%;border-collapse:collapse;font-size:12.5px;table-layout:fixed}.vs-sheet th,.vs-sheet td{border:1px solid #d9d9d2;padding:6px 5px;text-align:center;vertical-align:middle}' +
      '.vs-sheet th{background:#f1f1ec;font-size:11.5px;white-space:normal;line-height:1.25}.vs-sheet th small,.vs-sheet td small{display:block;color:#777;font-weight:400;font-size:10.5px}.vs-sheet td:first-child,.vs-sheet th:first-child{text-align:start;width:21%}' +
      '.vs-sheet td b{font-size:14px}.vs-sheet .vs-total td{background:#eef7f1;font-weight:700}.vs-dash{color:#bbb}</style>' : '';
    return css + '<section class="panel vs-sheet"><h3>' + t.title + '</h3><p class="muted vs-hint">' + t.hint + '</p>' +
      '<div class="tablewrap"><table>' + head + body + '</table></div></section>';
  };
})();

/* ---------- 10. Points without a player: hidden behind one button ----------
   The score should come from player actions. "+1 Opponent error" and "+1 Opponent point"
   stay available for rare cases, behind the "Point without player" button. */
(function () {
  'use strict';
  var TXT = { fr: 'Point sans joueur…', ar: 'نقطة بدون لاعب…', en: 'Point without player…' };
  window.__vsMore = function () { return !!(window.__vs && window.__vs.I.vsMore); };
  window.__vsMoreBtn = function () {
    var t = TXT[window.__vs.f()] || TXT.fr;
    return '<button class="q vs-more" data-act="vsMore">' + t + '</button>';
  };
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-act]');
    if (!el || !window.__vs) return;
    if (el.dataset.act === 'vsMore') window.__vs.I.vsMore = true;
    else if (el.dataset.act === 'team' || el.dataset.act === 'sel' || el.dataset.act === 'home') window.__vs.I.vsMore = false;
  });
})();
