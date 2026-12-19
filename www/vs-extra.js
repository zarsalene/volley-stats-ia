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
    setTimeout(hideSplash, Math.max(0, 700 - (Date.now() - started)));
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
        lines: ['« +1 Faute adverse » : l’adversaire fait une faute.', '« +1 Point adverse » : l’adversaire marque sans action de notre joueur.', 'La flèche annule la dernière action.', 'Touchez une ligne de l’historique pour la supprimer.'] },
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
        lines: ['«+1 خطأ المنافس»: المنافس ارتكب خطأ.', '«+1 نقطة للمنافس»: المنافس سجّل دون حركة من لاعبنا.', 'السهم يلغي آخر حركة.', 'المس سطرًا في السجل لحذفه.'] },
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
        lines: ['"+1 Opponent error": the opponent made an error.', '"+1 Opponent point": the opponent scored with no action from our player.', 'The arrow cancels the last action.', 'Tap a line in the history to delete it.'] },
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
