(function () {
  "use strict";

  var STATUS_KEY = "wordcard_status_v1";
  var PREFS_KEY = "wordcard_prefs_v1";

  // ---------- 数据准备 ----------
  function buildId(unit, en) { return unit + "::" + en; }

  var ALL_WORDS = [];
  (window.WORD_DATA || []).forEach(function (group) {
    group.words.forEach(function (w) {
      ALL_WORDS.push({ id: buildId(group.unit, w.en), unit: group.unit, en: w.en, zh: w.zh });
    });
  });

  // ---------- 持久化 ----------
  function loadJSON(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; }
    catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  var statusMap = loadJSON(STATUS_KEY, {}); // id -> 'known' | 'unknown'
  var prefs = loadJSON(PREFS_KEY, { units: [], front: "en", shuffle: true });

  function setStatus(id, val) {
    statusMap[id] = val;
    saveJSON(STATUS_KEY, statusMap);
  }

  // ---------- DOM ----------
  var $ = function (id) { return document.getElementById(id); };
  var screens = { setup: $("setup"), study: $("study"), done: $("done") };

  function show(name) {
    Object.keys(screens).forEach(function (k) {
      screens[k].classList.toggle("hidden", k !== name);
    });
  }

  // ---------- 设置界面 ----------
  function countsForUnit(unit) {
    var total = 0, unknown = 0, known = 0;
    ALL_WORDS.forEach(function (w) {
      if (w.unit !== unit) return;
      total++;
      if (statusMap[w.id] === "unknown") unknown++;
      else if (statusMap[w.id] === "known") known++;
    });
    return { total: total, unknown: unknown, known: known };
  }

  function renderUnits() {
    var list = $("unitList");
    list.innerHTML = "";
    (window.WORD_DATA || []).forEach(function (group) {
      var c = countsForUnit(group.unit);
      var selected = prefs.units.indexOf(group.unit) !== -1;
      var chip = document.createElement("label");
      chip.className = "unit-chip" + (selected ? " selected" : "");
      chip.innerHTML =
        '<input type="checkbox" ' + (selected ? "checked" : "") + ' />' +
        '<span class="u-name">' + group.unit + "</span>" +
        '<span class="u-meta">' + c.total +
        (c.unknown ? ' · <span class="u-bad">' + c.unknown + " 不会</span>" : "") +
        "</span>";
      var input = chip.querySelector("input");
      input.addEventListener("change", function () {
        if (input.checked) {
          if (prefs.units.indexOf(group.unit) === -1) prefs.units.push(group.unit);
        } else {
          prefs.units = prefs.units.filter(function (u) { return u !== group.unit; });
        }
        chip.classList.toggle("selected", input.checked);
        saveJSON(PREFS_KEY, prefs);
        updateReviewPanel();
      });
      list.appendChild(chip);
    });
  }

  function selectedWords() {
    if (!prefs.units.length) return [];
    return ALL_WORDS.filter(function (w) { return prefs.units.indexOf(w.unit) !== -1; });
  }

  function allUnknownWords() {
    return ALL_WORDS.filter(function (w) { return statusMap[w.id] === "unknown"; });
  }

  function updateReviewPanel() {
    var sel = selectedWords();
    var unknownAll = allUnknownWords();
    var info = $("reviewInfo");
    var totalKnown = 0;
    ALL_WORDS.forEach(function (w) { if (statusMap[w.id] === "known") totalKnown++; });

    info.innerHTML =
      "已选 <b>" + sel.length + "</b> 个单词　|　" +
      '累计已会 <b class="ok">' + totalKnown + "</b>　|　" +
      '待复习「不会」 <b class="warn">' + unknownAll.length + "</b>";

    $("startBtn").disabled = sel.length === 0;
    $("startBtn").style.opacity = sel.length === 0 ? ".5" : "1";
    $("reviewUnknownBtn").disabled = unknownAll.length === 0;
  }

  // 正面选择
  Array.prototype.forEach.call($("frontSide").children, function (btn) {
    btn.addEventListener("click", function () {
      Array.prototype.forEach.call($("frontSide").children, function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      prefs.front = btn.getAttribute("data-side");
      saveJSON(PREFS_KEY, prefs);
    });
    if (btn.getAttribute("data-side") === prefs.front) {
      Array.prototype.forEach.call($("frontSide").children, function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
    }
  });

  // shuffle
  $("shuffle").checked = prefs.shuffle !== false;
  $("shuffle").addEventListener("change", function () {
    prefs.shuffle = $("shuffle").checked;
    saveJSON(PREFS_KEY, prefs);
  });

  $("selectAll").addEventListener("click", function () {
    prefs.units = (window.WORD_DATA || []).map(function (g) { return g.unit; });
    saveJSON(PREFS_KEY, prefs);
    renderUnits();
    updateReviewPanel();
  });
  $("selectNone").addEventListener("click", function () {
    prefs.units = [];
    saveJSON(PREFS_KEY, prefs);
    renderUnits();
    updateReviewPanel();
  });

  $("resetBtn").addEventListener("click", function () {
    if (confirm("确定清除所有「会 / 不会」的进度记录吗？此操作不可撤销。")) {
      statusMap = {};
      saveJSON(STATUS_KEY, statusMap);
      renderUnits();
      updateReviewPanel();
    }
  });

  // ---------- 学习会话 ----------
  var session = null;

  function shuffleArr(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function startSession(words, title) {
    if (!words.length) return;
    var queue = prefs.shuffle ? shuffleArr(words) : words.slice();
    session = {
      queue: queue,
      index: 0,
      title: title || "",
      known: 0,
      unknown: 0,
      roundUnknown: []
    };
    show("study");
    renderCard();
    updateStudyStats();
  }

  function renderCard() {
    var card = $("flashcard");
    card.classList.remove("flipped");
    var w = session.queue[session.index];
    var frontIsEn = prefs.front === "en";

    var frontText = frontIsEn ? w.en : w.zh;
    var backText = frontIsEn ? w.zh : w.en;
    $("frontTag").textContent = frontIsEn ? "英文" : "中文";
    $("backTag").textContent = frontIsEn ? "中文" : "英文";
    $("frontText").textContent = frontText;
    $("backText").textContent = backText;

    // 进度
    var total = session.queue.length;
    $("progressText").textContent = (session.index + 1) + " / " + total;
    $("progressFill").style.width = ((session.index) / total * 100) + "%";

    card.classList.remove("swap-in");
    void card.offsetWidth;
    card.classList.add("swap-in");
  }

  function updateStudyStats() {
    $("knownCount").textContent = session.known;
    $("unknownCount").textContent = session.unknown;
    $("leftCount").textContent = session.queue.length - session.index;
  }

  function flip() {
    $("flashcard").classList.toggle("flipped");
  }

  function judge(known) {
    var w = session.queue[session.index];
    setStatus(w.id, known ? "known" : "unknown");
    if (known) session.known++;
    else { session.unknown++; session.roundUnknown.push(w); }

    var card = $("flashcard");
    card.classList.add("swap-out");
    setTimeout(function () {
      card.classList.remove("swap-out");
      session.index++;
      if (session.index >= session.queue.length) {
        finishSession();
      } else {
        renderCard();
        updateStudyStats();
      }
    }, 160);
  }

  function finishSession() {
    var s = session;
    $("doneTitle").textContent = s.title ? s.title + " 完成！" : "本轮完成！";
    $("doneStats").innerHTML =
      "本轮共 <b>" + s.queue.length + "</b> 个　·　" +
      '会 <b class="ok">' + s.known + "</b>　·　" +
      '不会 <b class="warn">' + s.unknown + "</b>";
    $("doneReviewBtn").style.display = s.roundUnknown.length ? "" : "none";
    show("done");
  }

  // 卡片交互
  $("flashcard").addEventListener("click", flip);
  $("markKnown").addEventListener("click", function () { judge(true); });
  $("markUnknown").addEventListener("click", function () { judge(false); });
  $("backBtn").addEventListener("click", function () {
    session = null;
    renderUnits();
    updateReviewPanel();
    show("setup");
  });

  // 键盘快捷键
  document.addEventListener("keydown", function (e) {
    if (screens.study.classList.contains("hidden")) return;
    if (e.code === "Space") { e.preventDefault(); flip(); }
    else if (e.code === "ArrowRight" || e.key.toLowerCase() === "j") { e.preventDefault(); judge(true); }
    else if (e.code === "ArrowLeft" || e.key.toLowerCase() === "f") { e.preventDefault(); judge(false); }
  });

  // 开始按钮
  $("startBtn").addEventListener("click", function () {
    startSession(selectedWords(), "本轮学习");
  });
  $("reviewUnknownBtn").addEventListener("click", function () {
    startSession(allUnknownWords(), "复习「不会」");
  });

  // 完成界面按钮
  $("doneReviewBtn").addEventListener("click", function () {
    if (session && session.roundUnknown.length) {
      startSession(session.roundUnknown.slice(), "复习「不会」");
    }
  });
  $("doneAgainBtn").addEventListener("click", function () {
    if (session) startSession(session.queue.slice(), session.title);
  });
  $("doneHomeBtn").addEventListener("click", function () {
    session = null;
    renderUnits();
    updateReviewPanel();
    show("setup");
  });

  // ---------- 初始化 ----------
  renderUnits();
  updateReviewPanel();
  show("setup");
})();
