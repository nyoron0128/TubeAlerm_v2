(() => {
  "use strict";

  const els = {
    dateText: document.getElementById("dateText"),
    timeText: document.getElementById("timeText"),
    alarmForm: document.getElementById("alarmForm"),
    videoInput: document.getElementById("videoInput"),
    timeInput: document.getElementById("timeInput"),
    volumeIncreaseInput: document.getElementById("volumeIncreaseInput"),
    resetButton: document.getElementById("resetButton"),
    armButton: document.getElementById("armButton"),
    testButton: document.getElementById("testButton"),
    stopButton: document.getElementById("stopButton"),
    status: document.getElementById("status"),
    permissionStatus: document.getElementById("permissionStatus"),
    historyList: document.getElementById("historyList"),
    historyEmpty: document.getElementById("historyEmpty"),
    historyNotice: document.getElementById("historyNotice"),
  };

  const historyKey = "tubeAlerm.videoHistory.v1";
  let videoHistory = readHistory();
  const pendingTitles = new Set();

  function videoUrl(videoId) {
    return `https://www.youtube.com/watch?v=${videoId}`;
  }

  function readHistory() {
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || "[]");
      if (!Array.isArray(saved)) return [];
      const seen = new Set();
      return saved.filter((item) => {
        if (!item || !/^[A-Za-z0-9_-]{11}$/.test(item.videoId)
          || !normalizeTime(item.time) || seen.has(item.videoId)) return false;
        seen.add(item.videoId);
        return true;
      }).map((item) => ({
        videoId: item.videoId,
        title: typeof item.title === "string" ? item.title : "",
        time: normalizeTime(item.time),
      }));
    } catch {
      els.historyNotice.textContent = "履歴を読み込めませんでした。このページで設定した動画は表示できます。";
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(historyKey, JSON.stringify(videoHistory));
      els.historyNotice.textContent = "";
    } catch {
      els.historyNotice.textContent = "履歴を保存できません。このページを閉じると今回の変更は失われます。";
    }
  }

  function rememberVideo(videoId, time) {
    const previous = videoHistory.find((item) => item.videoId === videoId);
    videoHistory = [
      { videoId, time, title: previous?.title || "" },
      ...videoHistory.filter((item) => item.videoId !== videoId),
    ];
    saveHistory();
    renderHistory();
    if (!previous?.title) void fetchVideoTitle(videoId);
  }

  async function fetchVideoTitle(videoId) {
    if (pendingTitles.has(videoId)) return;
    pendingTitles.add(videoId);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const params = new URLSearchParams({ url: videoUrl(videoId), format: "json" });
      const response = await fetch(`https://www.youtube.com/oembed?${params}`, {
        signal: controller.signal,
      });
      if (!response.ok) return;
      const data = await response.json();
      if (typeof data.title !== "string" || !data.title.trim()) return;
      const item = videoHistory.find((entry) => entry.videoId === videoId);
      if (!item) return;
      item.title = data.title.trim();
      saveHistory();
      renderHistory();
    } catch {
      // タイトルを取得できなくても、動画IDで履歴を利用できる。
    } finally {
      clearTimeout(timeout);
      pendingTitles.delete(videoId);
    }
  }

  function renderHistory() {
    els.historyList.replaceChildren();
    els.historyEmpty.hidden = videoHistory.length > 0;
    for (const item of videoHistory) {
      const row = document.createElement("li");
      const title = document.createElement("button");
      title.type = "button";
      title.className = "historyTitle";
      title.textContent = item.title || `動画ID: ${item.videoId}`;
      title.title = "この動画でアラームを設定";
      title.addEventListener("click", () => {
        els.videoInput.value = videoUrl(item.videoId);
        if (!els.timeInput.value) {
          els.timeInput.value = `${item.time.slice(0, 2)}:${item.time.slice(2, 4)}`;
        }
        els.alarmForm.requestSubmit();
      });
      const external = document.createElement("a");
      external.className = "historyExternal";
      external.href = videoUrl(item.videoId);
      external.target = "_blank";
      external.rel = "noopener noreferrer";
      external.textContent = "↗";
      external.setAttribute("aria-label", `${item.title || item.videoId} をYouTubeで開く（別タブ）`);
      external.title = "YouTubeで開く（別タブ）";
      row.append(title, external);
      els.historyList.append(row);
    }
  }

  const state = {
    player: null,
    playerReady: false,
    pendingVideoId: "",
    pendingPlayback: "",
    videoId: "",
    alarmHHMM: "",
    firedForMinute: "",
    stoppedForMinute: "",
    userArmed: false,
    wakeLock: null,
  };

  function initializeAlarm() {
    const params = readParams();
    state.videoId = params.videoId;
    state.alarmHHMM = params.time;

    if (state.videoId) {
      els.videoInput.value = `https://www.youtube.com/watch?v=${state.videoId}`;
    }
    if (state.alarmHHMM) {
      els.timeInput.value = `${state.alarmHHMM.slice(0, 2)}:${state.alarmHHMM.slice(2, 4)}`;
    }

    renderStatus();
  }

  window.onYouTubeIframeAPIReady = () => {
    createOrLoadPlayer(state.videoId || "dQw4w9WgXcQ");
  };

  function readParams() {
    const params = new URLSearchParams(location.search);
    const rawVid = params.get("vid") || "";
    const rawTime = params.get("time") || "";

    return {
      videoId: extractYouTubeId(rawVid),
      time: normalizeTime(rawTime),
    };
  }

  function extractYouTubeId(value) {
    const text = String(value || "").trim();

    const patterns = [
      /youtu\.be\/([A-Za-z0-9_-]{11})/,
      /youtube\.com\/watch\?[^#]*v=([A-Za-z0-9_-]{11})/,
      /youtube\.com\/embed\/([A-Za-z0-9_-]{11})/,
      /youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/,
      /^([A-Za-z0-9_-]{11})$/,
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match) return match[1];
    }
    return "";
  }

  function normalizeTime(value) {
    const text = String(value || "").replace(/\D/g, "");
    if (!/^\d{4}$/.test(text)) return "";

    const hh = Number(text.slice(0, 2));
    const mm = Number(text.slice(2, 4));
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return "";

    return `${pad2(hh)}${pad2(mm)}`;
  }

  function parseTimeInput(value) {
    const text = value.trim()
      .replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10))
      .replace(/：/g, ":");
    const match = /^(?:([0-9]{1,2}):([0-9]{2})|([0-9]{4}))/.exec(text);
    if (!match) return "";

    const [, hours, minutes, compact] = match;
    return normalizeTime(compact ?? (hours.padStart(2, "0") + minutes));
  }

  function createOrLoadPlayer(videoId) {
    state.pendingVideoId = videoId;
    if (!window.YT || !window.YT.Player) return;

    if (state.player) {
      if (!state.playerReady) return;
      state.player.loadVideoById(videoId);
      state.player.pauseVideo();
      state.pendingVideoId = "";
      return;
    }

    state.player = new YT.Player("player", {
      videoId,
      playerVars: {
        rel: 0,
        loop: 1,
        playlist: videoId,
        playsinline: 1,
        origin: location.origin,
      },
      events: {
        onReady: () => {
          state.playerReady = true;
          state.player.setVolume(50);
          if (state.pendingVideoId && state.pendingVideoId !== videoId) {
            state.player.loadVideoById(state.pendingVideoId);
          }
          state.pendingVideoId = "";
          state.player.pauseVideo();
          const pendingPlayback = state.pendingPlayback;
          state.pendingPlayback = "";
          if (pendingPlayback === "arm") void armPlayback();
          if (pendingPlayback === "test") testPlayback();
        },
        onStateChange: onPlayerStateChange,
      },
    });
  }

  function onPlayerStateChange(event) {
    if (!window.YT || event.data !== YT.PlayerState.ENDED) return;
    if (els.volumeIncreaseInput.checked) {
      const nextVolume = Math.min(100, state.player.getVolume() + 10);
      state.player.setVolume(nextVolume);
    }
  }

  async function armPlayback() {
    if (!state.playerReady) {
      state.pendingPlayback = "arm";
      els.permissionStatus.textContent = "動画プレイヤーの準備中です。準備ができ次第、再生許可の有効化を試みます。";
      return;
    }

    state.userArmed = true;
    try {
      state.player.unMute();
      state.player.setVolume(50);

      // ユーザー操作の直後に短く再生して、以後の再生許可を取りにいく。
      state.player.playVideo();
      setTimeout(() => {
        if (state.playerReady && currentHHMM() !== state.alarmHHMM) {
          state.player.pauseVideo();
        }
      }, 600);

      await requestWakeLock();
      els.permissionStatus.textContent = "再生許可を有効化済み。タブを開いたまま、PCをスリープさせずに使う。";
    } catch (error) {
      els.permissionStatus.textContent = "ブラウザにより自動再生が制限された。テスト再生ボタンで再生できるか確認する。";
    }
  }

  async function requestWakeLock() {
    if (!("wakeLock" in navigator)) return;
    try {
      state.wakeLock = await navigator.wakeLock.request("screen");
    } catch {
      state.wakeLock = null;
    }
  }

  function setAlarm(videoId, hhmm) {
    state.videoId = videoId;
    state.alarmHHMM = hhmm;
    els.timeInput.value = `${hhmm.slice(0, 2)}:${hhmm.slice(2)}`;
    state.firedForMinute = "";
    state.stoppedForMinute = "";

    createOrLoadPlayer(videoId);

    const url = new URL(location.href);
    url.searchParams.set("vid", videoId);
    url.searchParams.set("time", hhmm);
    history.replaceState(null, "", url);

    renderStatus();
    rememberVideo(videoId, hhmm);
  }

  function resetAlarm() {
    state.pendingPlayback = "";
    state.alarmHHMM = "";
    state.firedForMinute = "";
    state.stoppedForMinute = "";
    els.timeInput.value = "";

    const url = new URL(location.href);
    url.searchParams.delete("time");
    history.replaceState(null, "", url);

    if (state.playerReady) state.player.stopVideo();
    renderStatus();
  }

  function renderClock() {
    const now = new Date();
    els.dateText.textContent = `${now.getFullYear()}/${pad2(now.getMonth() + 1)}/${pad2(now.getDate())}`;
    els.timeText.textContent = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  }

  function renderStatus() {
    if (!state.alarmHHMM) {
      els.status.className = "status off";
      els.status.textContent = "アラームなし";
      document.title = "TubeAlerm";
      return;
    }

    const displayTime = `${state.alarmHHMM.slice(0, 2)}:${state.alarmHHMM.slice(2, 4)}`;
    els.status.className = "status on";
    els.status.textContent = `アラームセット中：${displayTime}`;
    document.title = `TubeAlerm - ${displayTime}`;
  }

  function tick() {
    renderClock();

    if (!state.playerReady || !state.videoId || !state.alarmHHMM) return;

    const hhmm = currentHHMM();
    const today = new Date().toDateString();
    const minuteKey = `${today}-${hhmm}`;

    if (hhmm === state.alarmHHMM && state.firedForMinute !== minuteKey) {
      state.firedForMinute = minuteKey;
      state.stoppedForMinute = "";

      state.player.unMute();
      state.player.setVolume(50);

      try {
        state.player.playVideo();
        els.permissionStatus.textContent = state.userArmed
          ? "指定時刻になったため再生を開始した。"
          : "指定時刻になった。再生されない場合は、事前に再生許可を有効化する必要がある。";
      } catch {
        els.permissionStatus.textContent = "ブラウザにより再生がブロックされた。";
      }
    }

    const stopHHMM = stopHHMMAfter3Hours(state.alarmHHMM);
    const stopMinuteKey = `${today}-${stopHHMM}`;

    if (hhmm === stopHHMM && state.stoppedForMinute !== stopMinuteKey) {
      state.stoppedForMinute = stopMinuteKey;
      state.player.stopVideo();
      els.permissionStatus.textContent = "再生開始から3時間経過したため停止した。";
    }
  }

  function stopHHMMAfter3Hours(hhmm) {
    if (!hhmm) return "";

    const hh = Number(hhmm.slice(0, 2));
    const mm = hhmm.slice(2, 4);
    const stopHour = (hh + 3) % 24;

    return `${pad2(stopHour)}${mm}`;
  }

  function currentHHMM() {
    const now = new Date();
    return `${pad2(now.getHours())}${pad2(now.getMinutes())}`;
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  let composingTime = false;
  els.timeInput.addEventListener("compositionstart", () => { composingTime = true; });
  els.timeInput.addEventListener("compositionend", () => { composingTime = false; });
  els.timeInput.addEventListener("focus", () => els.timeInput.select());
  els.timeInput.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || document.activeElement === els.timeInput) return;

    // Keep the first click from placing the caret over the selection made on focus.
    event.preventDefault();
    els.timeInput.focus();
  });

  els.alarmForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (composingTime) return;

    const videoId = extractYouTubeId(els.videoInput.value);
    if (!videoId) {
      els.permissionStatus.textContent = "YouTube URL または 11文字のVideo IDを入力する。";
      return;
    }

    const time = parseTimeInput(els.timeInput.value);
    if (!time) {
      els.permissionStatus.textContent = "再生時刻を00:00〜23:59の範囲で入力してください（例：0730 または 07:30）。";
      return;
    }

    setAlarm(videoId, time);
    els.timeInput.blur();
    await armPlayback();
  });

  els.resetButton.addEventListener("click", resetAlarm);
  els.armButton.addEventListener("click", armPlayback);
  function testPlayback() {
    if (!state.playerReady) {
      state.pendingPlayback = "test";
      els.permissionStatus.textContent = "動画プレイヤーの準備中です。準備ができ次第、テスト再生します。";
      return;
    }
    state.player.unMute();
    state.player.setVolume(50);
    state.player.playVideo();
  }
  els.testButton.addEventListener("click", testPlayback);
  els.stopButton.addEventListener("click", () => {
    state.pendingPlayback = "";
    if (state.playerReady) state.player.stopVideo();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      requestWakeLock();
    }
  });

  initializeAlarm();
  if (window.YT && window.YT.Player) window.onYouTubeIframeAPIReady();
  renderHistory();
  renderClock();
  setInterval(tick, 1000);
})();
