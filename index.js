(function () {
    "use strict";

    var EXT_ID = "st-mini-loader-v8";
    var STORAGE_KEY = "st_mini_loader_v7_cfg";
    var HIDDEN_VIDEO_CSS = "position:fixed;right:2px;bottom:2px;width:96px;height:54px;opacity:0.015;pointer-events:none;z-index:99;";

    var THEMES = {
        night: {
            name: "🌌 星夜琉璃",
            cardBg: "rgba(20, 22, 32, 0.93)",
            headerBg: "rgba(255, 255, 255, 0.07)",
            pillBg: "rgba(20, 22, 32, 0.88)",
            border: "rgba(255, 255, 255, 0.18)",
            text: "#f3f4f6",
            subText: "#9ca3af",
            accent: "#10b981",
            accentSoft: "rgba(16, 185, 129, 0.25)",
            accentText: "#6ee7b7",
            finishAccent: "#f59e0b",
            finishText: "#fcd34d",
            btnBg: "rgba(255, 255, 255, 0.12)",
            canvasBg1: "#12141f",
            canvasBg2: "#1b1f30",
            canvasCard: "rgba(255, 255, 255, 0.05)"
        },
        sakura: {
            name: "🌸 樱粉奶油",
            cardBg: "rgba(255, 246, 249, 0.95)",
            headerBg: "rgba(244, 114, 182, 0.12)",
            pillBg: "rgba(255, 242, 247, 0.92)",
            border: "rgba(236, 72, 153, 0.3)",
            text: "#4a2233",
            subText: "#9d5b75",
            accent: "#ec4899",
            accentSoft: "rgba(236, 72, 153, 0.18)",
            accentText: "#db2777",
            finishAccent: "#e11d48",
            finishText: "#be123c",
            btnBg: "rgba(236, 72, 153, 0.14)",
            canvasBg1: "#fff5f8",
            canvasBg2: "#ffe4ed",
            canvasCard: "rgba(236, 72, 153, 0.07)"
        },
        parchment: {
            name: "📜 暖茶羊皮卷",
            cardBg: "rgba(249, 243, 230, 0.95)",
            headerBg: "rgba(180, 83, 9, 0.09)",
            pillBg: "rgba(247, 239, 224, 0.92)",
            border: "rgba(180, 83, 9, 0.28)",
            text: "#3b2e25",
            subText: "#856b54",
            accent: "#d97706",
            accentSoft: "rgba(217, 119, 6, 0.18)",
            accentText: "#b45309",
            finishAccent: "#15803d",
            finishText: "#166534",
            btnBg: "rgba(180, 83, 9, 0.13)",
            canvasBg1: "#f9f3e6",
            canvasBg2: "#efe3ca",
            canvasCard: "rgba(180, 83, 9, 0.06)"
        },
        ice: {
            name: "🧊 极简冰透",
            cardBg: "rgba(22, 34, 48, 0.80)",
            headerBg: "rgba(56, 189, 248, 0.1)",
            pillBg: "rgba(22, 34, 48, 0.84)",
            border: "rgba(125, 211, 252, 0.28)",
            text: "#f0f9ff",
            subText: "#94a3b8",
            accent: "#38bdf8",
            accentSoft: "rgba(56, 189, 248, 0.24)",
            accentText: "#7dd3fc",
            finishAccent: "#34d399",
            finishText: "#6ee7b7",
            btnBg: "rgba(125, 211, 252, 0.15)",
            canvasBg1: "#131f2e",
            canvasBg2: "#1c2e42",
            canvasCard: "rgba(56, 189, 248, 0.07)"
        }
    };

    var defaultSettings = {
        enabled: true,
        pipEnabled: false,
        showPill: true,
        pillCollapsed: false,
        antiSpoiler: false,
        autoResumePip: true,
        keepAwake: true,
        theme: "night",
        fontSize: "medium",
        charLimit: 140,
        autoHideSec: 5,
        customTags: "",
        posX: 20,
        posY: 80,
        pillX: -1,
        pillY: 52
    };

    var settings = Object.assign({}, defaultSettings);
    try {
        var saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
            var parsed = JSON.parse(saved);
            settings = Object.assign({}, defaultSettings, parsed);
        }
    } catch (e) {}

    function saveSettings() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        } catch (e) {}
    }

    function getTheme() {
        return THEMES[settings.theme] || THEMES.night;
    }

    function isIOSDevice() {
        var ua = navigator.userAgent || "";
        var iOS = /iPad|iPhone|iPod/.test(ua);
        var iPadOS = (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        return iOS || iPadOS;
    }

    var isGenerating = false;
    var justFinished = false;
    var genStartTime = 0;
    var finalElapsedSec = 0;
    var currentSpeed = 0;
    var latestSnippet = "等待酒馆生成内容...";
    var totalCharCount = 0;
    var activeCharName = "角色";
    var uiTimer = null;
    var hideCardTimer = null;
    var renderTimer = null;
    var lastRenderTime = 0;
    var lastExtractTime = 0;
    var lastRawLen = -1;
    var lastRawTail = "";

    var pipCanvas = null;
    var pipCtx = null;
    var pipVideo = null;
    var pipStream = null;
    var docPipWindow = null;
    var isPipActive = false;
    var frameTick = 0;
    var pumpTimer = null;
    var waitReadyTimer = null;
    var isModalOpen = false;

    var lastPipLeaveTime = 0;
    var pipInterruptedByLock = false;
    var resumeListenerBound = false;
    var wakeLockSentinel = null;

    function requestScreenWakeLock() {
        if (!settings.keepAwake) { return; }
        if (!isGenerating && !isPipActive) { return; }
        if (wakeLockSentinel) { return; }
        try {
            if (navigator.wakeLock && typeof navigator.wakeLock.request === "function" && document.visibilityState === "visible") {
                navigator.wakeLock.request("screen").then(function (sentinel) {
                    wakeLockSentinel = sentinel;
                    sentinel.addEventListener("release", function () {
                        wakeLockSentinel = null;
                    });
                }).catch(function () {});
            }
        } catch (e) {}
    }

    function releaseScreenWakeLock() {
        if (isGenerating || isPipActive) { return; }
        if (wakeLockSentinel) {
            try { wakeLockSentinel.release().catch(function () {}); } catch (e) {}
            wakeLockSentinel = null;
        }
    }

    function detectCharacterName() {
        try {
            if (window.SillyTavern && typeof window.SillyTavern.getContext === "function") {
                var ctx = window.SillyTavern.getContext();
                if (ctx && ctx.name2 && String(ctx.name2).trim()) {
                    return String(ctx.name2).trim();
                }
            }
            var chat = document.getElementById("chat");
            if (chat) {
                var node = chat.lastElementChild;
                var steps = 0;
                while (node && steps < 10) {
                    if (node.classList && node.classList.contains("mes") && node.getAttribute("is_user") !== "true") {
                        var nm = node.querySelector(".ch_name");
                        if (nm && nm.textContent && nm.textContent.trim()) {
                            return nm.textContent.trim();
                        }
                    }
                    node = node.previousElementSibling;
                    steps++;
                }
            }
        } catch (e) {}
        return "角色";
    }

    function stripCustomUserTags(str) {
        if (!settings.customTags || !String(settings.customTags).trim()) {
            return str;
        }
        var rawTags = String(settings.customTags).split(/[,，\s]+/);
        var out = str;
        for (var i = 0; i < rawTags.length; i++) {
            var t = rawTags[i].replace(/[<>/]/g, "").trim();
            if (!t) { continue; }
            var safeTag = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            try {
                var regClosed = new RegExp("<" + safeTag + "\\b[\\s\\S]*?<\\/" + safeTag + ">", "gi");
                var regOpen = new RegExp("<" + safeTag + "\\b[\\s\\S]*$", "gi");
                out = out.replace(regClosed, "");
                out = out.replace(regOpen, "");
            } catch (e) {}
        }
        return out;
    }

    function cleanStoryText(rawStr) {
        if (!rawStr) { return ""; }
        var s = String(rawStr);

        if (s.indexOf("<") !== -1) {
            if (/<script/i.test(s)) {
                s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
                s = s.replace(/<script[\s\S]*$/gi, "");
            }
            if (/<style/i.test(s)) {
                s = s.replace(/<style[\s\S]*?<\/style>/gi, "");
                s = s.replace(/<style[\s\S]*$/gi, "");
            }
            if (/<thinking/i.test(s)) {
                s = s.replace(/<thinking[\s\S]*?<\/thinking>/gi, "");
                s = s.replace(/<thinking[\s\S]*$/gi, "");
            }
            if (/<think/i.test(s)) {
                s = s.replace(/<think[\s\S]*?<\/think>/gi, "");
                s = s.replace(/<think[\s\S]*$/gi, "");
            }
            s = stripCustomUserTags(s);
            if (s.indexOf("<") !== -1) {
                s = s.replace(/<[^>]+>/g, " ");
            }
        } else {
            s = stripCustomUserTags(s);
        }

        if (s.indexOf("\x60\x60\x60") !== -1) {
            s = s.replace(/\x60{3}[\s\S]*?\x60{3}/g, "");
            s = s.replace(/\x60{3}[\s\S]*$/g, "");
        }

        if (s.indexOf("\n") === -1 && s.indexOf("\r") === -1) {
            return s.replace(/\s+/g, " ").trim();
        }

        var lines = s.split(/\r?\n/);
        var cleanLines = [];
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) { continue; }
            var hasCodeHint = line.indexOf(".") !== -1 || line.indexOf("(") !== -1 || line.indexOf(";") !== -1 || line.indexOf("=") !== -1;
            if (hasCodeHint) {
                if (line.indexOf("document.getElementById") !== -1) { continue; }
                if (line.indexOf("document.querySelector") !== -1) { continue; }
                if (line.indexOf(".innerText") !== -1 || line.indexOf(".innerHTML") !== -1) { continue; }
                if (line.indexOf("parsed.") !== -1 || line.indexOf("window.") !== -1) { continue; }
                if (line.indexOf("const ") === 0 || line.indexOf("let ") === 0 || line.indexOf("var ") === 0) { continue; }
                if (line.indexOf("function(") !== -1 || line.indexOf("function ") !== -1) { continue; }
                if (line.indexOf("');") !== -1 || line.indexOf("\");") !== -1) { continue; }
            }
            if (/^[{}()[\];,.\s]+$/.test(line)) { continue; }
            cleanLines.push(line);
        }
        return cleanLines.join(" ").replace(/\s+/g, " ").trim();
    }

    function getDisplaySnippet() {
        if (settings.antiSpoiler) {
            if (isGenerating) {
                return "🙈 防剧透保护中 · " + activeCharName + " 正在努力码字，写完将第一时间提醒你~";
            }
            if (justFinished && totalCharCount > 0) {
                return "🎉 " + activeCharName + " 已完成全部回复（共 " + totalCharCount + " 字），快回正文揭晓剧情吧！";
            }
            return "🙈 防剧透模式已就绪 · 生成期间将自动隐藏正文内容";
        }
        return latestSnippet;
    }

    function injectStyles() {
        if (document.getElementById(EXT_ID + "-style")) { return; }
        var style = document.createElement("style");
        style.id = EXT_ID + "-style";
        style.textContent = [
            "@keyframes stMlPulse { 0%, 100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.24); opacity: 0.65; } }",
            "@keyframes stMlShimmer { 0% { background-position: 0% 50%; } 100% { background-position: 200% 50%; } }",
            "@keyframes stMlGlow { 0%, 100% { box-shadow: 0 0 0px rgba(245, 158, 11, 0); } 50% { box-shadow: 0 0 12px rgba(245, 158, 11, 0.72); } }",
            "#st-ml-float-card { position: fixed; z-index: 2147483640; width: 312px; border-radius: 16px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); overflow: hidden; display: none; user-select: none; touch-action: none; }",
            "#st-ml-shimmer-bar { height: 3px; width: 100%; background: linear-gradient(90deg, transparent, var(--ml-accent, #10b981), var(--ml-accent-text, #6ee7b7), transparent); background-size: 200% 100%; animation: stMlShimmer 2s linear infinite; display: none; }",
            "#st-ml-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; cursor: move; font-size: 12px; font-weight: 600; }",
            "#st-ml-title-wrap { display: flex; align-items: center; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; max-width: 175px; }",
            "#st-ml-status-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 7px; flex-shrink: 0; }",
            "#st-ml-status-dot.pulsing { animation: stMlPulse 1.5s ease-in-out infinite; }",
            "#st-ml-body { padding: 11px 13px; line-height: 1.58; max-height: 112px; overflow: hidden; word-break: break-all; }",
            "#st-ml-footer { display: flex; align-items: center; justify-content: space-between; padding: 6px 13px 9px; font-size: 11px; }",
            ".st-ml-btn { cursor: pointer; padding: 2px 7px; border-radius: 7px; border: none; font-size: 11px; font-weight: 500; }",
            ".st-ml-btn:hover { opacity: 0.85; }",
            ".st-ml-btn:active { transform: scale(0.95); }",
            "#st-ml-quick-pill { position: fixed; z-index: 2147483639; display: flex; align-items: center; border-radius: 22px; padding: 3px 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.32); font-size: 11px; user-select: none; touch-action: none; cursor: grab; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }",
            "#st-ml-quick-pill.resume-wait { animation: stMlGlow 1.6s ease-in-out infinite; }",
            "#st-ml-quick-pill:active { cursor: grabbing; }",
            "#st-ml-quick-pill.collapsed { padding: 5px 8px; border-radius: 50%; opacity: 0.68; }",
            "#st-ml-quick-pill.collapsed:hover { opacity: 1; }",
            ".st-ml-pill-item { cursor: pointer; padding: 3px 7px; border-radius: 14px; white-space: nowrap; }",
            ".st-ml-pill-min { cursor: pointer; padding: 2px 6px; border-radius: 12px; font-weight: bold; font-size: 12px; line-height: 1; }",
            ".st-ml-pill-sep { width: 1px; height: 12px; margin: 0 3px; opacity: 0.25; }",
            "#st-ml-pip-modal { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 2147483645; width: 330px; max-width: 92vw; background: rgba(18, 20, 28, 0.98); border: 1px solid rgba(110, 231, 183, 0.45); border-radius: 16px; padding: 15px; color: #fff; box-shadow: 0 16px 40px rgba(0,0,0,0.78); display: none; text-align: center; font-size: 13px; }",
            "#st-ml-pip-modal h4 { margin: 0 0 8px; font-size: 14px; color: #6ee7b7; }",
            "#st-ml-pip-modal p { margin: 0 0 10px; font-size: 12px; color: #d1d5db; line-height: 1.5; text-align: left; }",
            "#st-ml-pip-video-host { width: 100%; border-radius: 10px; overflow: hidden; background: #000; margin-bottom: 10px; border: 1px solid rgba(255,255,255,0.15); }"
        ].join("\n");
        document.head.appendChild(style);
    }

    function applyThemeToDOM() {
        var t = getTheme();
        var card = document.getElementById("st-ml-float-card");
        var header = document.getElementById("st-ml-header");
        var body = document.getElementById("st-ml-body");
        var footer = document.getElementById("st-ml-footer");
        var pill = document.getElementById("st-ml-quick-pill");

        var fontMap = { small: "12px", medium: "13.5px", large: "15.5px" };
        var bodyFontSize = fontMap[settings.fontSize] || "13.5px";

        if (card) {
            card.style.background = t.cardBg;
            card.style.color = t.text;
            card.style.border = "1px solid " + (justFinished ? t.finishAccent : t.border);
            card.style.setProperty("--ml-accent", t.accent);
            card.style.setProperty("--ml-accent-text", t.accentText);
        }
        if (header) {
            header.style.background = t.headerBg;
            header.style.borderBottom = "1px solid " + t.border;
        }
        if (body) {
            body.style.color = t.text;
            body.style.fontSize = bodyFontSize;
        }
        if (footer) {
            footer.style.color = t.subText;
            footer.style.borderTop = "1px solid " + t.border;
        }
        var btns = card ? card.querySelectorAll(".st-ml-btn") : [];
        for (var i = 0; i < btns.length; i++) {
            btns[i].style.background = t.btnBg;
            btns[i].style.color = t.text;
        }

        if (pill) {
            pill.style.background = t.pillBg;
            pill.style.color = t.text;
            pill.style.border = "1px solid " + (pipInterruptedByLock ? t.finishAccent : t.border);
            var seps = pill.querySelectorAll(".st-ml-pill-sep");
            for (var j = 0; j < seps.length; j++) {
                seps[j].style.background = t.text;
            }
            var minBtn = document.getElementById("st-ml-pill-min");
            if (minBtn) { minBtn.style.color = t.subText; }
        }

        if (docPipWindow && !docPipWindow.closed) {
            docPipWindow.document.body.style.background = t.canvasBg1;
            docPipWindow.document.body.style.color = t.text;
        }
    }

    function drawRoundRect(ctx, x, y, w, h, r) {
        var radius = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.arcTo(x + w, y, x + w, y + h, radius);
        ctx.arcTo(x + w, y + h, x, y + h, radius);
        ctx.arcTo(x, y + h, x, y, radius);
        ctx.arcTo(x, y, x + w, y, radius);
        ctx.closePath();
    }

    function stopPipStream() {
        if (pumpTimer) {
            clearInterval(pumpTimer);
            pumpTimer = null;
        }
        if (waitReadyTimer) {
            clearInterval(waitReadyTimer);
            waitReadyTimer = null;
        }
        if (pipStream && typeof pipStream.getTracks === "function") {
            var tracks = pipStream.getTracks();
            for (var i = 0; i < tracks.length; i++) {
                try { tracks[i].stop(); } catch (e) {}
            }
        }
        pipStream = null;
        if (pipVideo) {
            try { pipVideo.pause(); } catch (e) {}
            try { pipVideo.srcObject = null; } catch (e) {}
            pipVideo.style.cssText = "display:none;";
        }
    }

    function pumpCanvasFrames(times, gap) {
        if (pumpTimer) {
            clearInterval(pumpTimer);
            pumpTimer = null;
        }
        var count = 0;
        var maxCount = times || 6;
        drawPipCanvas();
        pumpTimer = setInterval(function () {
            count++;
            drawPipCanvas();
            if (pipVideo && pipVideo.paused) {
                var p = pipVideo.play();
                if (p && p.catch) { p.catch(function () {}); }
            }
            if (count >= maxCount) {
                clearInterval(pumpTimer);
                pumpTimer = null;
            }
        }, gap || 45);
    }

    function rebuildStreamIfDead() {
        if (!pipCanvas || !pipVideo) { return; }
        if (!isModalOpen) {
            pipVideo.style.cssText = HIDDEN_VIDEO_CSS;
        }
        var needRebuild = !pipStream;
        if (pipStream && typeof pipStream.getVideoTracks === "function") {
            var tracks = pipStream.getVideoTracks();
            if (!tracks || tracks.length === 0 || tracks[0].readyState === "ended") {
                needRebuild = true;
            }
        }
        drawPipCanvas();
        if (needRebuild) {
            if (pipStream && typeof pipStream.getTracks === "function") {
                var oldTracks = pipStream.getTracks();
                for (var i = 0; i < oldTracks.length; i++) {
                    try { oldTracks[i].stop(); } catch (e) {}
                }
            }
            try {
                if (pipCanvas.captureStream) {
                    pipStream = pipCanvas.captureStream(10);
                } else if (pipCanvas.mozCaptureStream) {
                    pipStream = pipCanvas.mozCaptureStream(10);
                }
                if (pipStream) {
                    pipVideo.srcObject = pipStream;
                }
            } catch (e) {}
        }
        if (pipVideo.paused) {
            var p = pipVideo.play();
            if (p && p.catch) { p.catch(function () {}); }
        }
    }

    function onPipEntered() {
        if (waitReadyTimer) {
            clearInterval(waitReadyTimer);
            waitReadyTimer = null;
        }
        if (pumpTimer) {
            clearInterval(pumpTimer);
            pumpTimer = null;
        }
        isPipActive = true;
        pipInterruptedByLock = false;
        unbindAutoResumeGesture();
        settings.pipEnabled = true;
        saveSettings();
        requestScreenWakeLock();
        updatePillUI();
        hideGuideModal();
        drawPipCanvas();
    }

    function onPipExited() {
        var wasActive = isPipActive;
        isPipActive = false;
        lastPipLeaveTime = Date.now();
        if (wasActive && document.hidden && settings.autoResumePip !== false) {
            pipInterruptedByLock = true;
            bindAutoResumeGesture();
        } else {
            settings.pipEnabled = false;
            saveSettings();
        }
        if (!isModalOpen) {
            stopPipStream();
        }
        releaseScreenWakeLock();
        updatePillUI();
    }

    function ensurePipMedia() {
        if (pipCanvas && pipVideo) {
            rebuildStreamIfDead();
            return;
        }

        pipCanvas = document.createElement("canvas");
        pipCanvas.width = 520;
        pipCanvas.height = 292;
        pipCtx = pipCanvas.getContext("2d");

        pipVideo = document.createElement("video");
        pipVideo.id = "st-ml-pip-video";
        pipVideo.muted = true;
        pipVideo.defaultMuted = true;
        pipVideo.volume = 0;
        pipVideo.autoplay = true;
        pipVideo.playsInline = true;
        pipVideo.controls = false;
        pipVideo.disablePictureInPicture = false;
        pipVideo.setAttribute("muted", "");
        pipVideo.setAttribute("autoplay", "");
        pipVideo.setAttribute("playsinline", "");
        pipVideo.setAttribute("webkit-playsinline", "");
        pipVideo.style.cssText = HIDDEN_VIDEO_CSS;

        document.body.appendChild(pipVideo);
        rebuildStreamIfDead();

        pipVideo.addEventListener("enterpictureinpicture", onPipEntered);
        pipVideo.addEventListener("leavepictureinpicture", onPipExited);
        pipVideo.addEventListener("webkitpresentationmodechanged", function () {
            if (!pipVideo) { return; }
            if (pipVideo.webkitPresentationMode === "picture-in-picture") {
                onPipEntered();
            } else if (pipVideo.webkitPresentationMode === "inline") {
                onPipExited();
            }
        });
    }

    function warmUpVideoSync() {
        ensurePipMedia();
        drawPipCanvas();
        if (pipVideo && pipVideo.paused) {
            var p = pipVideo.play();
            if (p && p.catch) { p.catch(function () {}); }
        }
        pumpCanvasFrames(6, 40);
    }

    function tryWebkitPipSync() {
        if (!pipVideo) { return false; }
        try {
            if (typeof pipVideo.webkitSupportsPresentationMode === "function" &&
                pipVideo.webkitSupportsPresentationMode("picture-in-picture") &&
                typeof pipVideo.webkitSetPresentationMode === "function") {
                pipVideo.webkitSetPresentationMode("picture-in-picture");
                return true;
            }
        } catch (e) {}
        return false;
    }

    function openPipSilentAttempt() {
        if (isPipActive || document.pictureInPictureElement) { return; }
        ensurePipMedia();
        drawPipCanvas();
        if (pipVideo && pipVideo.paused) {
            var p = pipVideo.play();
            if (p && p.catch) { p.catch(function () {}); }
        }
        if (isIOSDevice() && tryWebkitPipSync()) {
            return;
        }
        try {
            if (pipVideo && typeof pipVideo.requestPictureInPicture === "function") {
                pipVideo.requestPictureInPicture().then(function () {
                    onPipEntered();
                }).catch(function () {
                    tryWebkitPipSync();
                });
                return;
            }
        } catch (e) {}
        tryWebkitPipSync();
    }

    function onUserFirstTouchAfterUnlock(e) {
        if (!pipInterruptedByLock) {
            unbindAutoResumeGesture();
            return;
        }
        var target = e && e.target ? e.target : null;
        var id = target && target.id ? target.id : "";
        pipInterruptedByLock = false;
        unbindAutoResumeGesture();
        updatePillUI();

        if (id === "st-ml-pill-pip" || id === "st-ml-card-pip" || id === "st-ml-ext-open-pip" || id === "st-ml-pill-min") {
            return;
        }
        openPipSilentAttempt();
    }

    function bindAutoResumeGesture() {
        if (resumeListenerBound) { return; }
        resumeListenerBound = true;
        document.addEventListener("touchend", onUserFirstTouchAfterUnlock, true);
        document.addEventListener("click", onUserFirstTouchAfterUnlock, true);
    }

    function unbindAutoResumeGesture() {
        if (!resumeListenerBound) { return; }
        resumeListenerBound = false;
        document.removeEventListener("touchend", onUserFirstTouchAfterUnlock, true);
        document.removeEventListener("click", onUserFirstTouchAfterUnlock, true);
    }

    function bindVisibilityAndLockWatcher() {
        document.addEventListener("visibilitychange", function () {
            if (document.hidden) {
                var justLeft = (Date.now() - lastPipLeaveTime) < 1600;
                if ((isPipActive || justLeft) && settings.autoResumePip !== false) {
                    pipInterruptedByLock = true;
                }
            } else {
                if (isPipActive || isModalOpen) {
                    rebuildStreamIfDead();
                }
                if (isGenerating || isPipActive) {
                    requestScreenWakeLock();
                }
                if (pipInterruptedByLock && settings.autoResumePip !== false) {
                    if (settings.pillCollapsed) {
                        settings.pillCollapsed = false;
                    }
                    bindAutoResumeGesture();
                    updatePillUI();
                }
            }
        });
    }

    function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
        var chars = Array.from(text || "");
        var line = "";
        var lines = [];
        for (var i = 0; i < chars.length; i++) {
            var testLine = line + chars[i];
            if (ctx.measureText(testLine).width > maxWidth && line.length > 0) {
                lines.push(line);
                line = chars[i];
            } else {
                line = testLine;
            }
        }
        if (line) { lines.push(line); }
        var startIdx = Math.max(0, lines.length - maxLines);
        var visible = lines.slice(startIdx);
        for (var j = 0; j < visible.length; j++) {
            ctx.fillText(visible[j], x, y + j * lineHeight);
        }
    }

    function drawPipCanvas() {
        if (!pipCtx || !pipCanvas) { return; }
        var ctx = pipCtx;
        var w = pipCanvas.width;
        var h = pipCanvas.height;
        var t = getTheme();

        var grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, t.canvasBg1);
        grad.addColorStop(1, t.canvasBg2);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        var borderCol = isGenerating ? t.accent : (justFinished ? t.finishAccent : t.border);
        drawRoundRect(ctx, 8, 8, w - 16, h - 16, 18);
        ctx.fillStyle = t.canvasCard;
        ctx.fill();
        ctx.lineWidth = (isGenerating || justFinished) ? 3.5 : 2;
        ctx.strokeStyle = borderCol;
        ctx.stroke();

        var elapsed = isGenerating ? Math.floor((Date.now() - genStartTime) / 1000) : finalElapsedSec;
        var shortName = activeCharName.length > 8 ? (activeCharName.slice(0, 8) + "..") : activeCharName;

        var statusTitle = "○ " + shortName + " · 待命中";
        var titleColor = t.subText;
        if (isGenerating) {
            statusTitle = "● " + shortName + " 书写中 (" + elapsed + "s)";
            titleColor = t.accentText;
        } else if (justFinished) {
            statusTitle = "🎉 " + shortName + " 回复已完成！";
            titleColor = t.finishText;
        }

        ctx.fillStyle = titleColor;
        ctx.font = "bold 20px sans-serif";
        ctx.fillText(statusTitle, 24, 44);

        var metaRight = totalCharCount + " 字";
        if (isGenerating && currentSpeed > 0) {
            metaRight = totalCharCount + "字 · " + currentSpeed + "字/s";
        }
        ctx.fillStyle = t.subText;
        ctx.font = "16px sans-serif";
        var rw = ctx.measureText(metaRight).width;
        ctx.fillText(metaRight, w - 24 - rw, 43);

        ctx.strokeStyle = t.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(22, 58);
        ctx.lineTo(w - 22, 58);
        ctx.stroke();

        var sizeConf = {
            small: { font: "18px sans-serif", lh: 27, lines: 6, startY: 88 },
            medium: { font: "21px sans-serif", lh: 32, lines: 5, startY: 92 },
            large: { font: "25px sans-serif", lh: 38, lines: 4, startY: 96 }
        };
        var sc = sizeConf[settings.fontSize] || sizeConf.medium;

        if (settings.antiSpoiler) {
            drawRoundRect(ctx, 26, 78, w - 52, h - 112, 14);
            ctx.fillStyle = t.accentSoft;
            ctx.fill();

            ctx.fillStyle = justFinished ? t.finishText : t.accentText;
            ctx.font = "bold 22px sans-serif";
            var spTitle = isGenerating
                ? "🙈 防剧透保护开启中"
                : (justFinished ? "🎉 剧情已就绪，快回酒馆揭晓！" : "🙈 防剧透模式待命中");
            ctx.fillText(spTitle, 44, 125);

            ctx.fillStyle = t.text;
            ctx.font = "18px sans-serif";
            var spSub = isGenerating
                ? ("已接收 " + totalCharCount + " 字  |  耗时 " + elapsed + " 秒  |  " + currentSpeed + " 字/秒")
                : (totalCharCount > 0 ? ("本次共生成 " + totalCharCount + " 字 · 正文内容已隐藏") : "生成期间将隐藏剧透文字，仅提示进度");
            ctx.fillText(spSub, 44, 162);
        } else {
            ctx.fillStyle = t.text;
            ctx.font = sc.font;
            wrapCanvasText(ctx, getDisplaySnippet(), 24, sc.startY, w - 48, sc.lh, sc.lines);
        }

        frameTick = (frameTick + 1) % 2;
        ctx.fillStyle = frameTick === 0 ? "rgba(255,255,255,0.012)" : "rgba(0,0,0,0.012)";
        ctx.fillRect(0, 0, 2, 2);

        if (pipStream && typeof pipStream.getVideoTracks === "function") {
            var tracks = pipStream.getVideoTracks();
            if (tracks && tracks[0] && typeof tracks[0].requestFrame === "function") {
                try { tracks[0].requestFrame(); } catch (e) {}
            }
        }
    }

    function showGuideModal() {
        var modal = document.getElementById("st-ml-pip-modal");
        if (!modal) { return; }
        isModalOpen = true;
        ensurePipMedia();
        var titleEl = document.getElementById("st-ml-modal-title");
        var descEl = document.getElementById("st-ml-modal-desc");
        var ios = isIOSDevice();

        if (titleEl) {
            titleEl.textContent = ios ? "📺 iOS 跨屏画中画启动与诊断" : "📺 跨屏画中画手动启动器";
        }
        if (descEl) {
            if (ios) {
                descEl.innerHTML = [
                    "1. 请先点下方 <b>[🔄 重试自动拉起]</b> 或画面上的 <b>[画中画]</b> 图标。<br/>",
                    "2. 若仍无反应，请排查苹果 3 项限制：<br/>",
                    "&nbsp;&nbsp;• 请用 <b>Safari / Chrome</b> 打开（微信/QQ内置不支持）<br/>",
                    "&nbsp;&nbsp;• 若开了 iPhone <b>低电量模式(黄电池)</b> 请先关闭<br/>",
                    "&nbsp;&nbsp;• 检查 <b>设置 → 通用 → 画中画</b> 是否已开启"
                ].join("");
            } else {
                descEl.innerHTML = "当前浏览器限制自动弹出跨屏窗。<br/>请点下方 <b>[🔄 重试自动拉起]</b>，或点击实时画面右下角的 <b>[画中画 / 全屏]</b> 按钮即可悬浮到桌面：";
            }
        }

        var host = document.getElementById("st-ml-pip-video-host");
        if (host && pipVideo) {
            pipVideo.style.cssText = "width:100%;height:155px;opacity:1;pointer-events:auto;display:block;background:#000;";
            pipVideo.controls = true;
            host.appendChild(pipVideo);
            pumpCanvasFrames(12, 60);
            var p = pipVideo.play();
            if (p && p.catch) { p.catch(function () {}); }
        }
        modal.style.display = "block";
    }

    function hideGuideModal() {
        isModalOpen = false;
        var modal = document.getElementById("st-ml-pip-modal");
        if (modal) { modal.style.display = "none"; }
        if (pipVideo && pipVideo.parentNode && pipVideo.parentNode.id === "st-ml-pip-video-host") {
            pipVideo.controls = false;
            document.body.appendChild(pipVideo);
            if (isPipActive) {
                pipVideo.style.cssText = HIDDEN_VIDEO_CSS;
            }
        }
        if (!isPipActive) {
            stopPipStream();
        }
    }

    function executeNativePipRequest() {
        if (!pipVideo) {
            showGuideModal();
            return;
        }
        if (pipVideo.paused) {
            var p = pipVideo.play();
            if (p && p.catch) { p.catch(function () {}); }
        }

        if (isIOSDevice()) {
            if (tryWebkitPipSync()) {
                return;
            }
            if (typeof pipVideo.requestPictureInPicture === "function") {
                pipVideo.requestPictureInPicture().then(function () {
                    onPipEntered();
                }).catch(function () {
                    if (!tryWebkitPipSync()) {
                        showGuideModal();
                    }
                });
                return;
            }
            showGuideModal();
            return;
        }

        if (typeof pipVideo.requestPictureInPicture === "function") {
            pipVideo.requestPictureInPicture().then(function () {
                onPipEntered();
            }).catch(function () {
                if (!tryWebkitPipSync()) {
                    tryDocumentPipOrModal();
                }
            });
            return;
        }

        if (tryWebkitPipSync()) {
            return;
        }

        tryDocumentPipOrModal();
    }

    function tryDocumentPipOrModal() {
        if (window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === "function") {
            var t = getTheme();
            window.documentPictureInPicture.requestWindow({ width: 350, height: 195 }).then(function (pipWin) {
                docPipWindow = pipWin;
                onPipEntered();
                pipWin.document.body.style.cssText = "margin:0;background:" + t.canvasBg1 + ";color:" + t.text + ";font-family:sans-serif;display:flex;flex-direction:column;justify-content:center;padding:14px;";
                var head = pipWin.document.createElement("div");
                head.id = "st-doc-pip-head";
                head.style.cssText = "font-size:12px;font-weight:bold;margin-bottom:8px;opacity:0.85;";
                head.textContent = "✨ " + activeCharName;
                var box = pipWin.document.createElement("div");
                box.id = "st-doc-pip-box";
                box.style.cssText = "font-size:14px;line-height:1.55;word-break:break-all;";
                box.textContent = getDisplaySnippet();
                pipWin.document.body.appendChild(head);
                pipWin.document.body.appendChild(box);
                pipWin.addEventListener("pagehide", function () {
                    docPipWindow = null;
                    onPipExited();
                });
            }).catch(function () {
                showGuideModal();
            });
            return;
        }
        showGuideModal();
    }

    function toggleCrossScreenPip() {
        pipInterruptedByLock = false;
        unbindAutoResumeGesture();

        if (document.pictureInPictureElement) {
            document.exitPictureInPicture().catch(function () {});
            isPipActive = false;
            settings.pipEnabled = false;
            saveSettings();
            stopPipStream();
            releaseScreenWakeLock();
            updatePillUI();
            return;
        }

        if (pipVideo && pipVideo.webkitPresentationMode === "picture-in-picture" && typeof pipVideo.webkitSetPresentationMode === "function") {
            try { pipVideo.webkitSetPresentationMode("inline"); } catch (e) {}
            isPipActive = false;
            settings.pipEnabled = false;
            saveSettings();
            stopPipStream();
            releaseScreenWakeLock();
            updatePillUI();
            return;
        }

        if (docPipWindow && !docPipWindow.closed) {
            docPipWindow.close();
            docPipWindow = null;
            isPipActive = false;
            settings.pipEnabled = false;
            saveSettings();
            stopPipStream();
            releaseScreenWakeLock();
            updatePillUI();
            return;
        }

        ensurePipMedia();
        pumpCanvasFrames(8, 35);

        if (pipVideo && pipVideo.paused) {
            var playPromise = pipVideo.play();
            if (playPromise && playPromise.catch) {
                playPromise.catch(function () {});
            }
        }

        if (pipVideo && pipVideo.readyState >= 2) {
            executeNativePipRequest();
            return;
        }

        if (waitReadyTimer) {
            clearInterval(waitReadyTimer);
            waitReadyTimer = null;
        }
        var waited = 0;
        waitReadyTimer = setInterval(function () {
            waited += 35;
            drawPipCanvas();
            if (pipVideo && pipVideo.readyState >= 2) {
                clearInterval(waitReadyTimer);
                waitReadyTimer = null;
                executeNativePipRequest();
            } else if (waited >= 385) {
                clearInterval(waitReadyTimer);
                waitReadyTimer = null;
                executeNativePipRequest();
            }
        }, 35);
    }

    function applyPillPosition(pill) {
        if (!pill) { return; }
        if (typeof settings.pillX === "number" && settings.pillX >= 0) {
            var maxX = Math.max(10, window.innerWidth - 60);
            var maxY = Math.max(10, window.innerHeight - 40);
            var px = Math.max(4, Math.min(maxX, settings.pillX));
            var py = Math.max(4, Math.min(maxY, settings.pillY || 52));
            pill.style.left = px + "px";
            pill.style.top = py + "px";
            pill.style.right = "auto";
        } else {
            pill.style.right = "12px";
            pill.style.top = (settings.pillY || 52) + "px";
            pill.style.left = "auto";
        }
    }

    function updatePillUI() {
        var t = getTheme();
        var pill = document.getElementById("st-ml-quick-pill");
        var btnToggle = document.getElementById("st-ml-pill-toggle");
        var btnPip = document.getElementById("st-ml-pill-pip");
        var btnMin = document.getElementById("st-ml-pill-min");
        var sep1 = document.getElementById("st-ml-pill-sep1");
        var sep2 = document.getElementById("st-ml-pill-sep2");

        var chkEnable = document.getElementById("st-ml-ext-enable");
        var chkShowPill = document.getElementById("st-ml-ext-show-pill");
        var chkSpoiler = document.getElementById("st-ml-ext-spoiler");
        var chkResume = document.getElementById("st-ml-ext-resume");
        var chkAwake = document.getElementById("st-ml-ext-awake");
        var btnCardSpoiler = document.getElementById("st-ml-card-spoiler");

        if (pill) {
            pill.style.display = settings.showPill !== false ? "flex" : "none";
            if (settings.pillCollapsed) {
                pill.classList.add("collapsed");
            } else {
                pill.classList.remove("collapsed");
            }
            if (pipInterruptedByLock) {
                pill.classList.add("resume-wait");
            } else {
                pill.classList.remove("resume-wait");
            }
        }

        var hideItems = !!settings.pillCollapsed;
        if (btnToggle) {
            btnToggle.style.display = hideItems ? "none" : "inline-block";
            btnToggle.textContent = settings.enabled ? "✨ 预览:开" : "✨ 预览:关";
            btnToggle.style.background = settings.enabled ? t.accentSoft : "transparent";
            btnToggle.style.color = settings.enabled ? t.accentText : t.text;
            btnToggle.style.fontWeight = settings.enabled ? "600" : "400";
        }
        if (sep1) { sep1.style.display = hideItems ? "none" : "inline-block"; }
        if (btnPip) {
            btnPip.style.display = hideItems ? "none" : "inline-block";
            if (pipInterruptedByLock) {
                btnPip.textContent = "📲 轻触恢复跨屏";
                btnPip.style.background = "rgba(245, 158, 11, 0.25)";
                btnPip.style.color = t.finishText;
                btnPip.style.fontWeight = "600";
            } else {
                btnPip.textContent = isPipActive ? "📺 跨屏:开" : "📺 跨屏";
                btnPip.style.background = isPipActive ? t.accentSoft : "transparent";
                btnPip.style.color = isPipActive ? t.accentText : t.text;
                btnPip.style.fontWeight = isPipActive ? "600" : "400";
            }
        }
        if (sep2) { sep2.style.display = hideItems ? "none" : "inline-block"; }
        if (btnMin) {
            btnMin.textContent = hideItems ? "✨" : "−";
            btnMin.title = hideItems ? "展开快捷胶囊 (可按住拖动)" : "收起为迷你圆点 (可按住拖动)";
        }

        if (btnCardSpoiler) {
            btnCardSpoiler.textContent = settings.antiSpoiler ? "🙈 防剧透" : "👁️ 显正文";
            btnCardSpoiler.style.background = settings.antiSpoiler ? t.accentSoft : t.btnBg;
            btnCardSpoiler.style.color = settings.antiSpoiler ? t.accentText : t.text;
        }

        if (chkEnable) { chkEnable.checked = !!settings.enabled; }
        if (chkShowPill) { chkShowPill.checked = settings.showPill !== false; }
        if (chkSpoiler) { chkSpoiler.checked = !!settings.antiSpoiler; }
        if (chkResume) { chkResume.checked = settings.autoResumePip !== false; }
        if (chkAwake) { chkAwake.checked = settings.keepAwake !== false; }

        applyThemeToDOM();
    }

    function updateCardUI() {
        var card = document.getElementById("st-ml-float-card");
        var t = getTheme();
        var elapsed = isGenerating ? Math.floor((Date.now() - genStartTime) / 1000) : finalElapsedSec;
        if (isGenerating && elapsed > 0) {
            currentSpeed = Math.round(totalCharCount / elapsed);
        }

        if (card) {
            if (!settings.enabled) {
                card.style.display = "none";
            } else if (isGenerating || card.dataset.manualShow === "1") {
                card.style.display = "block";
            }

            if (card.style.display === "block") {
                var titleEl = document.getElementById("st-ml-title-text");
                var bodyEl = document.getElementById("st-ml-body");
                var metaEl = document.getElementById("st-ml-meta");
                var rightMetaEl = document.getElementById("st-ml-meta-right");
                var dotEl = document.getElementById("st-ml-status-dot");
                var shimmerEl = document.getElementById("st-ml-shimmer-bar");

                var shortName = activeCharName.length > 7 ? (activeCharName.slice(0, 7) + "..") : activeCharName;

                if (shimmerEl) {
                    shimmerEl.style.display = isGenerating ? "block" : "none";
                }

                if (titleEl) {
                    if (isGenerating) {
                        titleEl.textContent = shortName + " 书写中 (" + elapsed + "s)";
                        titleEl.style.color = t.accentText;
                    } else if (justFinished) {
                        titleEl.textContent = "🎉 " + shortName + " 回复完成！";
                        titleEl.style.color = t.finishText;
                    } else {
                        titleEl.textContent = shortName + " · 预览待命";
                        titleEl.style.color = t.text;
                    }
                }

                if (dotEl) {
                    if (isGenerating) {
                        dotEl.style.background = t.accent;
                        dotEl.style.boxShadow = "0 0 8px " + t.accent;
                        dotEl.classList.add("pulsing");
                    } else if (justFinished) {
                        dotEl.style.background = t.finishAccent;
                        dotEl.style.boxShadow = "0 0 8px " + t.finishAccent;
                        dotEl.classList.remove("pulsing");
                    } else {
                        dotEl.style.background = t.subText;
                        dotEl.style.boxShadow = "none";
                        dotEl.classList.remove("pulsing");
                    }
                }

                if (bodyEl) {
                    bodyEl.textContent = getDisplaySnippet();
                }
                if (metaEl) {
                    metaEl.textContent = "已生成 " + totalCharCount + " 字";
                }
                if (rightMetaEl) {
                    rightMetaEl.textContent = (isGenerating && currentSpeed > 0)
                        ? ("⚡ " + currentSpeed + " 字/秒")
                        : (settings.antiSpoiler ? "🙈 防剧透开启" : "零音轨 · 纯只读");
                }

                card.style.borderColor = justFinished ? t.finishAccent : t.border;
            }
        }

        if (isPipActive || isModalOpen) {
            drawPipCanvas();
        }

        if (docPipWindow && !docPipWindow.closed) {
            var dHead = docPipWindow.document.getElementById("st-doc-pip-head");
            var dBox = docPipWindow.document.getElementById("st-doc-pip-box");
            if (dHead) {
                dHead.textContent = isGenerating
                    ? ("● " + activeCharName + " 书写中 (" + elapsed + "s) · " + totalCharCount + "字")
                    : (justFinished ? ("🎉 " + activeCharName + " 回复完成！(" + totalCharCount + "字)") : ("✨ " + activeCharName));
            }
            if (dBox) { dBox.textContent = getDisplaySnippet(); }
        }
    }

    function makeDraggable(card, handle) {
        var dragging = false;
        var startX = 0;
        var startY = 0;
        var origX = 0;
        var origY = 0;

        function onStart(e) {
            if (e.target && e.target.tagName === "BUTTON") { return; }
            dragging = true;
            var pt = e.touches ? e.touches[0] : e;
            startX = pt.clientX;
            startY = pt.clientY;
            var rect = card.getBoundingClientRect();
            origX = rect.left;
            origY = rect.top;
        }

        function onMove(e) {
            if (!dragging) { return; }
            var pt = e.touches ? e.touches[0] : e;
            var nx = origX + (pt.clientX - startX);
            var ny = origY + (pt.clientY - startY);
            nx = Math.max(4, Math.min(window.innerWidth - 120, nx));
            ny = Math.max(4, Math.min(window.innerHeight - 60, ny));
            card.style.left = nx + "px";
            card.style.top = ny + "px";
            settings.posX = nx;
            settings.posY = ny;
        }

        function onEnd() {
            if (dragging) {
                dragging = false;
                saveSettings();
            }
        }

        handle.addEventListener("mousedown", onStart);
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onEnd);

        handle.addEventListener("touchstart", onStart, { passive: true });
        window.addEventListener("touchmove", onMove, { passive: true });
        window.addEventListener("touchend", onEnd);
    }

    function makePillDraggable(pill) {
        var dragging = false;
        var hasMoved = false;
        var startX = 0;
        var startY = 0;
        var origX = 0;
        var origY = 0;

        function onStart(e) {
            dragging = true;
            hasMoved = false;
            var pt = e.touches ? e.touches[0] : e;
            startX = pt.clientX;
            startY = pt.clientY;
            var rect = pill.getBoundingClientRect();
            origX = rect.left;
            origY = rect.top;
        }

        function onMove(e) {
            if (!dragging) { return; }
            var pt = e.touches ? e.touches[0] : e;
            var dx = pt.clientX - startX;
            var dy = pt.clientY - startY;
            if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
                hasMoved = true;
            }
            if (!hasMoved) { return; }
            var nx = origX + dx;
            var ny = origY + dy;
            nx = Math.max(4, Math.min(window.innerWidth - Math.max(40, pill.offsetWidth), nx));
            ny = Math.max(4, Math.min(window.innerHeight - 36, ny));
            pill.style.left = nx + "px";
            pill.style.top = ny + "px";
            pill.style.right = "auto";
            settings.pillX = nx;
            settings.pillY = ny;
        }

        function onEnd() {
            if (!dragging) { return; }
            dragging = false;
            if (hasMoved) {
                pill.dataset.justDragged = "1";
                saveSettings();
                setTimeout(function () {
                    pill.dataset.justDragged = "0";
                }, 80);
            }
        }

        pill.addEventListener("mousedown", onStart);
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onEnd);

        pill.addEventListener("touchstart", onStart, { passive: true });
        window.addEventListener("touchmove", onMove, { passive: true });
        window.addEventListener("touchend", onEnd);
    }

    function buildExtensionSettingsPanel() {
        var container = document.getElementById("extensions_settings2") || document.getElementById("extensions_settings");
        if (!container || document.getElementById("st-ml-settings-drawer")) { return; }

        var wrapper = document.createElement("div");
        wrapper.id = "st-ml-settings-drawer";
        wrapper.className = "inline-drawer";
        wrapper.innerHTML = [
            '<div class="inline-drawer-toggle inline-drawer-header">',
            '  <b>✨ 月光的生成内容悬浮小窗插件 </b>',
            '  <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>',
            '</div>',
            '<div class="inline-drawer-content" style="padding:10px;font-size:13px;line-height:1.75;">',
            '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:6px;">',
            '    <input type="checkbox" id="st-ml-ext-enable" />',
            '    <span>启用生成内容悬浮小窗</span>',
            '  </label>',
            '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:6px;">',
            '    <input type="checkbox" id="st-ml-ext-show-pill" />',
            '    <span>显示悬浮快捷胶囊（按住可任意拖动，点 − 可收起为小圆点）</span>',
            '  </label>',
            '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:6px;">',
            '    <input type="checkbox" id="st-ml-ext-spoiler" />',
            '    <span>🙈 开启<b>防剧透模式</b>（隐藏生成中的小说正文，仅显示字数、字速与完成提醒）</span>',
            '  </label>',
            '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:6px;">',
            '    <input type="checkbox" id="st-ml-ext-resume" />',
            '    <span>📲 <b>锁屏解锁后轻触自动恢复画中画</b>（锁屏中断后，回到页面随便点一下立刻弹回跨屏）</span>',
            '  </label>',
            '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px;">',
            '    <input type="checkbox" id="st-ml-ext-awake" />',
            '    <span>💡 生成/跨屏期间防手机自动息屏（需浏览器支持常亮 API）</span>',
            '  </label>',
            '  <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:10px;">',
            '    <span>🎨 主题皮肤：</span>',
            '    <select id="st-ml-ext-theme" class="text_pole" style="width:145px;">',
            '      <option value="night">🌌 星夜琉璃</option>',
            '      <option value="sakura">🌸 樱粉奶油</option>',
            '      <option value="parchment">📜 暖茶羊皮卷</option>',
            '      <option value="ice">🧊 极简冰透</option>',
            '    </select>',
            '    <span>🔠 字号：</span>',
            '    <select id="st-ml-ext-fontsize" class="text_pole" style="width:90px;">',
            '      <option value="small">小号</option>',
            '      <option value="medium">标准</option>',
            '      <option value="large">大号</option>',
            '    </select>',
            '  </div>',
            '  <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:10px;">',
            '    <span>截取字数：</span>',
            '    <input type="number" id="st-ml-ext-limit" class="text_pole" style="width:75px;" min="40" max="500" />',
            '    <span>完成后停留(秒)：</span>',
            '    <input type="number" id="st-ml-ext-autohide" class="text_pole" style="width:65px;" min="0" max="60" title="设为 0 则生成完不自动收起" />',
            '  </div>',
            '  <div style="margin-bottom:10px;">',
            '    <div style="margin-bottom:4px;">🧹 额外隐藏自定义标签（用逗号分隔，如 <code>status, summary</code>）：</div>',
            '    <input type="text" id="st-ml-ext-tags" class="text_pole" style="width:100%;" placeholder="内置已过滤 script/style/thinking，可在此补充其他标签名" />',
            '  </div>',
            '  <div style="display:flex;flex-wrap:wrap;gap:8px;">',
            '    <div id="st-ml-ext-test-card" class="menu_button" style="padding:5px 10px;cursor:pointer;">👁️ 预览页内小窗</div>',
            '    <div id="st-ml-ext-open-pip" class="menu_button" style="padding:5px 10px;cursor:pointer;">📺 启动跨屏画中画</div>',
            '    <div id="st-ml-ext-reset-pos" class="menu_button" style="padding:5px 10px;cursor:pointer;">🔄 重置位置</div>',
            '  </div>',
            '</div>'
        ].join("");

        container.appendChild(wrapper);

        var chk = document.getElementById("st-ml-ext-enable");
        if (chk) {
            chk.checked = !!settings.enabled;
            chk.addEventListener("change", function () {
                settings.enabled = chk.checked;
                saveSettings();
                updatePillUI();
                updateCardUI();
            });
        }

        var chkPill = document.getElementById("st-ml-ext-show-pill");
        if (chkPill) {
            chkPill.checked = settings.showPill !== false;
            chkPill.addEventListener("change", function () {
                settings.showPill = chkPill.checked;
                saveSettings();
                updatePillUI();
            });
        }

        var chkSpoiler = document.getElementById("st-ml-ext-spoiler");
        if (chkSpoiler) {
            chkSpoiler.checked = !!settings.antiSpoiler;
            chkSpoiler.addEventListener("change", function () {
                settings.antiSpoiler = chkSpoiler.checked;
                saveSettings();
                updatePillUI();
                updateCardUI();
            });
        }

        var chkResume = document.getElementById("st-ml-ext-resume");
        if (chkResume) {
            chkResume.checked = settings.autoResumePip !== false;
            chkResume.addEventListener("change", function () {
                settings.autoResumePip = chkResume.checked;
                if (!settings.autoResumePip) {
                    pipInterruptedByLock = false;
                    unbindAutoResumeGesture();
                }
                saveSettings();
                updatePillUI();
            });
        }

        var chkAwake = document.getElementById("st-ml-ext-awake");
        if (chkAwake) {
            chkAwake.checked = settings.keepAwake !== false;
            chkAwake.addEventListener("change", function () {
                settings.keepAwake = chkAwake.checked;
                saveSettings();
                if (settings.keepAwake) {
                    requestScreenWakeLock();
                } else if (wakeLockSentinel) {
                    try { wakeLockSentinel.release().catch(function () {}); } catch (e) {}
                    wakeLockSentinel = null;
                }
            });
        }

        var selTheme = document.getElementById("st-ml-ext-theme");
        if (selTheme) {
            selTheme.value = settings.theme || "night";
            selTheme.addEventListener("change", function () {
                settings.theme = selTheme.value;
                saveSettings();
                updatePillUI();
                updateCardUI();
            });
        }

        var selSize = document.getElementById("st-ml-ext-fontsize");
        if (selSize) {
            selSize.value = settings.fontSize || "medium";
            selSize.addEventListener("change", function () {
                settings.fontSize = selSize.value;
                saveSettings();
                applyThemeToDOM();
                updateCardUI();
            });
        }

        var numLimit = document.getElementById("st-ml-ext-limit");
        if (numLimit) {
            numLimit.value = settings.charLimit || 140;
            numLimit.addEventListener("change", function () {
                var v = parseInt(numLimit.value, 10);
                if (!isNaN(v) && v >= 40 && v <= 500) {
                    settings.charLimit = v;
                    saveSettings();
                }
            });
        }

        var numHide = document.getElementById("st-ml-ext-autohide");
        if (numHide) {
            numHide.value = typeof settings.autoHideSec === "number" ? settings.autoHideSec : 5;
            numHide.addEventListener("change", function () {
                var v = parseInt(numHide.value, 10);
                if (!isNaN(v) && v >= 0 && v <= 60) {
                    settings.autoHideSec = v;
                    saveSettings();
                }
            });
        }

        var inpTags = document.getElementById("st-ml-ext-tags");
        if (inpTags) {
            inpTags.value = settings.customTags || "";
            inpTags.addEventListener("change", function () {
                settings.customTags = inpTags.value || "";
                saveSettings();
            });
        }

        var btnTest = document.getElementById("st-ml-ext-test-card");
        if (btnTest) {
            btnTest.addEventListener("click", function () {
                activeCharName = detectCharacterName();
                var card = document.getElementById("st-ml-float-card");
                if (card) {
                    card.dataset.manualShow = "1";
                    card.style.display = "block";
                    updateCardUI();
                }
            });
        }

        var btnPip = document.getElementById("st-ml-ext-open-pip");
        if (btnPip) {
            btnPip.addEventListener("pointerdown", warmUpVideoSync);
            btnPip.addEventListener("touchstart", warmUpVideoSync, { passive: true });
            btnPip.addEventListener("click", function (e) {
                e.preventDefault();
                activeCharName = detectCharacterName();
                toggleCrossScreenPip();
            });
        }

        var btnReset = document.getElementById("st-ml-ext-reset-pos");
        if (btnReset) {
            btnReset.addEventListener("click", function () {
                settings.posX = 20;
                settings.posY = 80;
                settings.pillX = -1;
                settings.pillY = 52;
                settings.showPill = true;
                settings.pillCollapsed = false;
                saveSettings();
                var card = document.getElementById("st-ml-float-card");
                if (card) {
                    card.style.left = "20px";
                    card.style.top = "80px";
                    card.dataset.manualShow = "1";
                    card.style.display = "block";
                }
                var pill = document.getElementById("st-ml-quick-pill");
                applyPillPosition(pill);
                updatePillUI();
                updateCardUI();
            });
        }
    }

    function buildUI() {
        injectStyles();
        activeCharName = detectCharacterName();

        if (!document.getElementById("st-ml-float-card")) {
            var card = document.createElement("div");
            card.id = "st-ml-float-card";
            card.style.left = (settings.posX || 20) + "px";
            card.style.top = (settings.posY || 80) + "px";

            card.innerHTML = [
                '<div id="st-ml-shimmer-bar"></div>',
                '<div id="st-ml-header">',
                '  <div id="st-ml-title-wrap"><span id="st-ml-status-dot"></span><span id="st-ml-title-text">生成预览</span></div>',
                '  <div style="display:flex;gap:5px;flex-shrink:0;">',
                '    <button class="st-ml-btn" id="st-ml-card-spoiler" title="切换防剧透模式">👁️ 显正文</button>',
                '    <button class="st-ml-btn" id="st-ml-card-pip">📺 跨屏</button>',
                '    <button class="st-ml-btn" id="st-ml-card-close">✕</button>',
                '  </div>',
                '</div>',
                '<div id="st-ml-body">等待酒馆生成内容...</div>',
                '<div id="st-ml-footer">',
                '  <span id="st-ml-meta">已生成 0 字</span>',
                '  <span id="st-ml-meta-right">零音轨 · 纯只读</span>',
                '</div>'
            ].join("");

            document.body.appendChild(card);

            var header = document.getElementById("st-ml-header");
            makeDraggable(card, header);

            var btnSpoiler = document.getElementById("st-ml-card-spoiler");
            btnSpoiler.addEventListener("click", function (e) {
                e.stopPropagation();
                settings.antiSpoiler = !settings.antiSpoiler;
                saveSettings();
                updatePillUI();
                updateCardUI();
            });

            var btnClose = document.getElementById("st-ml-card-close");
            btnClose.addEventListener("click", function () {
                card.dataset.manualShow = "0";
                justFinished = false;
                card.style.display = "none";
            });

            var btnCardPip = document.getElementById("st-ml-card-pip");
            btnCardPip.addEventListener("pointerdown", warmUpVideoSync);
            btnCardPip.addEventListener("touchstart", warmUpVideoSync, { passive: true });
            btnCardPip.addEventListener("click", function (e) {
                e.preventDefault();
                e.stopPropagation();
                toggleCrossScreenPip();
            });
        }

        if (!document.getElementById("st-ml-quick-pill")) {
            var pill = document.createElement("div");
            pill.id = "st-ml-quick-pill";
            pill.innerHTML = [
                '<span class="st-ml-pill-item" id="st-ml-pill-toggle">✨ 预览:开</span>',
                '<span class="st-ml-pill-sep" id="st-ml-pill-sep1"></span>',
                '<span class="st-ml-pill-item" id="st-ml-pill-pip">📺 跨屏</span>',
                '<span class="st-ml-pill-sep" id="st-ml-pill-sep2"></span>',
                '<span class="st-ml-pill-min" id="st-ml-pill-min" title="收起/展开胶囊">−</span>'
            ].join("");
            document.body.appendChild(pill);

            applyPillPosition(pill);
            makePillDraggable(pill);

            var pToggle = document.getElementById("st-ml-pill-toggle");
            pToggle.addEventListener("click", function (e) {
                if (pill.dataset.justDragged === "1") { return; }
                e.stopPropagation();
                settings.enabled = !settings.enabled;
                saveSettings();
                updatePillUI();
                var card = document.getElementById("st-ml-float-card");
                if (card && settings.enabled) {
                    activeCharName = detectCharacterName();
                    card.dataset.manualShow = "1";
                    card.style.display = "block";
                }
                updateCardUI();
            });

            var pPip = document.getElementById("st-ml-pill-pip");
            pPip.addEventListener("pointerdown", warmUpVideoSync);
            pPip.addEventListener("touchstart", warmUpVideoSync, { passive: true });
            pPip.addEventListener("click", function (e) {
                if (pill.dataset.justDragged === "1") { return; }
                e.preventDefault();
                e.stopPropagation();
                activeCharName = detectCharacterName();
                toggleCrossScreenPip();
            });

            var pMin = document.getElementById("st-ml-pill-min");
            pMin.addEventListener("click", function (e) {
                if (pill.dataset.justDragged === "1") { return; }
                e.stopPropagation();
                settings.pillCollapsed = !settings.pillCollapsed;
                saveSettings();
                updatePillUI();
            });
        }

        if (!document.getElementById("st-ml-pip-modal")) {
            var modal = document.createElement("div");
            modal.id = "st-ml-pip-modal";
            modal.innerHTML = [
                '<h4 id="st-ml-modal-title">📺 跨屏画中画启动器</h4>',
                '<p id="st-ml-modal-desc"></p>',
                '<div id="st-ml-pip-video-host"></div>',
                '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;">',
                '  <button class="st-ml-btn" id="st-ml-modal-retry" style="padding:6px 11px;background:#3b82f6;color:#fff;">🔄 重试自动拉起</button>',
                '  <button class="st-ml-btn" id="st-ml-modal-float" style="padding:6px 11px;background:#10b981;color:#fff;">开启页内悬浮窗</button>',
                '  <button class="st-ml-btn" id="st-ml-modal-close" style="padding:6px 11px;background:rgba(255,255,255,0.16);color:#fff;">关闭</button>',
                '</div>'
            ].join("");
            document.body.appendChild(modal);

            document.getElementById("st-ml-modal-retry").addEventListener("click", function (e) {
                e.preventDefault();
                drawPipCanvas();
                executeNativePipRequest();
            });
            document.getElementById("st-ml-modal-close").addEventListener("click", function () {
                hideGuideModal();
            });
            document.getElementById("st-ml-modal-float").addEventListener("click", function () {
                hideGuideModal();
                settings.enabled = true;
                saveSettings();
                updatePillUI();
                var card = document.getElementById("st-ml-float-card");
                if (card) {
                    card.dataset.manualShow = "1";
                    card.style.display = "block";
                    updateCardUI();
                }
            });
        }

        buildExtensionSettingsPanel();
        applyThemeToDOM();
        updatePillUI();
    }

    function isAnyViewVisible() {
        if (isPipActive || isModalOpen) { return true; }
        if (!settings.enabled) { return false; }
        if (isGenerating) { return true; }
        var card = document.getElementById("st-ml-float-card");
        if (card && card.style.display === "block") { return true; }
        return false;
    }

    function getLastMessageTextNode() {
        var chat = document.getElementById("chat");
        if (!chat) { return null; }
        var node = chat.lastElementChild;
        var steps = 0;
        while (node && steps < 12) {
            if (node.classList && node.classList.contains("mes")) {
                return node.querySelector(".mes_text");
            }
            node = node.previousElementSibling;
            steps++;
        }
        return null;
    }

    function extractLatestGeneratingText(force) {
        if (!isGenerating) { return; }
        if (!isAnyViewVisible()) { return; }

        var now = Date.now();
        if (!force && (now - lastExtractTime < 220)) { return; }
        lastExtractTime = now;

        var mesText = getLastMessageTextNode();
        if (!mesText) { return; }

        var rawText = mesText.textContent || "";
        var rawLen = rawText.length;
        var tailSig = rawLen > 48 ? rawText.slice(-48) : rawText;
        if (!force && rawLen === lastRawLen && tailSig === lastRawTail) {
            return;
        }
        lastRawLen = rawLen;
        lastRawTail = tailSig;

        if (settings.antiSpoiler) {
            totalCharCount = rawLen;
            return;
        }

        var cleaned = cleanStoryText(rawText);
        totalCharCount = cleaned.length;
        if (cleaned.length > 0) {
            var limit = settings.charLimit || 140;
            latestSnippet = cleaned.length > limit ? ("..." + cleaned.slice(-limit)) : cleaned;
        }
    }

    function scheduleRenderUpdate(immediate) {
        if (!isAnyViewVisible()) { return; }
        var now = Date.now();
        var elapsed = now - lastRenderTime;
        if (immediate || elapsed >= 220) {
            if (renderTimer) {
                clearTimeout(renderTimer);
                renderTimer = null;
            }
            lastRenderTime = now;
            if (isGenerating) {
                extractLatestGeneratingText(immediate);
            }
            updateCardUI();
            return;
        }
        if (!renderTimer) {
            renderTimer = setTimeout(function () {
                renderTimer = null;
                if (!isAnyViewVisible()) { return; }
                lastRenderTime = Date.now();
                if (isGenerating) {
                    extractLatestGeneratingText(false);
                }
                updateCardUI();
            }, 220 - elapsed);
        }
    }

    function startGenerationState() {
        if (hideCardTimer) {
            clearTimeout(hideCardTimer);
            hideCardTimer = null;
        }
        if (renderTimer) {
            clearTimeout(renderTimer);
            renderTimer = null;
        }
        activeCharName = detectCharacterName();
        isGenerating = true;
        justFinished = false;
        genStartTime = Date.now();
        finalElapsedSec = 0;
        currentSpeed = 0;
        lastRawLen = -1;
        lastRawTail = "";
        latestSnippet = "正在接收 " + activeCharName + " 的流式响应...";
        totalCharCount = 0;
        requestScreenWakeLock();
        scheduleRenderUpdate(true);
    }

    function stopGenerationState() {
        if (!isGenerating) { return; }
        if (renderTimer) {
            clearTimeout(renderTimer);
            renderTimer = null;
        }
        extractLatestGeneratingText(true);
        finalElapsedSec = Math.max(1, Math.floor((Date.now() - genStartTime) / 1000));
        isGenerating = false;
        justFinished = true;
        releaseScreenWakeLock();
        updateCardUI();

        var staySec = typeof settings.autoHideSec === "number" ? settings.autoHideSec : 5;
        if (staySec > 0) {
            if (hideCardTimer) { clearTimeout(hideCardTimer); }
            hideCardTimer = setTimeout(function () {
                var card = document.getElementById("st-ml-float-card");
                if (card && !isGenerating && card.dataset.manualShow !== "1") {
                    card.style.display = "none";
                }
            }, staySec * 1000);
        }
    }

    function isStopBtnVisibleFast() {
        var stopBtn = document.getElementById("mes_stop");
        if (!stopBtn) { return false; }
        if (stopBtn.style && stopBtn.style.display === "none") { return false; }
        if (stopBtn.style && stopBtn.style.display && stopBtn.style.display !== "none") { return true; }
        return stopBtn.offsetParent !== null;
    }

    function bindTavernEvents() {
        try {
            var ctx = (window.SillyTavern && typeof window.SillyTavern.getContext === "function")
                ? window.SillyTavern.getContext()
                : null;
            if (ctx && ctx.eventSource && ctx.event_types) {
                var et = ctx.event_types;
                if (et.CHAT_CHANGED) {
                    ctx.eventSource.on(et.CHAT_CHANGED, function () {
                        justFinished = false;
                        lastRawLen = -1;
                        lastRawTail = "";
                        activeCharName = detectCharacterName();
                        if (isAnyViewVisible()) {
                            updateCardUI();
                        }
                    });
                }
                if (et.GENERATION_STARTED) {
                    ctx.eventSource.on(et.GENERATION_STARTED, startGenerationState);
                }
                if (et.STREAM_TOKEN_RECEIVED) {
                    ctx.eventSource.on(et.STREAM_TOKEN_RECEIVED, function () {
                        if (!isGenerating) {
                            startGenerationState();
                            return;
                        }
                        scheduleRenderUpdate(false);
                    });
                }
                if (et.GENERATION_ENDED) {
                    ctx.eventSource.on(et.GENERATION_ENDED, stopGenerationState);
                }
                if (et.GENERATION_STOPPED) {
                    ctx.eventSource.on(et.GENERATION_STOPPED, stopGenerationState);
                }
            }
        } catch (e) {}

        var chatEl = document.getElementById("chat");
        if (chatEl && window.MutationObserver) {
            var obs = new MutationObserver(function () {
                if (!isGenerating || !isAnyViewVisible()) { return; }
                scheduleRenderUpdate(false);
            });
            obs.observe(chatEl, { childList: true, subtree: true, characterData: true });
        }

        if (uiTimer) { clearInterval(uiTimer); }
        uiTimer = setInterval(function () {
            if (!document.getElementById("st-ml-settings-drawer")) {
                buildExtensionSettingsPanel();
            }
            var stopVisible = isStopBtnVisibleFast();
            if (stopVisible && !isGenerating) {
                startGenerationState();
            } else if (!stopVisible && isGenerating && (Date.now() - genStartTime > 1800)) {
                stopGenerationState();
            }
            if (isGenerating && isAnyViewVisible()) {
                scheduleRenderUpdate(false);
            } else if (isPipActive || isModalOpen) {
                drawPipCanvas();
            }
        }, 1000);
    }

    function init() {
        setTimeout(function () {
            buildUI();
            bindVisibilityAndLockWatcher();
            bindTavernEvents();
        }, 2500);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
