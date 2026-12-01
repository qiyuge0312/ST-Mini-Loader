(function () {
    "use strict";

    var EXT_ID = "st-mini-loader-v7";
    var STORAGE_KEY = "st_mini_loader_v7_cfg";

    var defaultSettings = {
        enabled: true,
        pipEnabled: false,
        showPill: true,
        pillCollapsed: false,
        charLimit: 140,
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

    var isGenerating = false;
    var genStartTime = 0;
    var latestSnippet = "等待酒馆生成内容...";
    var totalCharCount = 0;
    var uiTimer = null;
    var lastExtractTime = 0;

    var pipCanvas = null;
    var pipCtx = null;
    var pipVideo = null;
    var pipStream = null;
    var docPipWindow = null;
    var isPipActive = false;

    function cleanStoryText(rawStr) {
        if (!rawStr) { return ""; }
        var s = String(rawStr);
        s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
        s = s.replace(/<script[\s\S]*$/gi, "");
        s = s.replace(/<style[\s\S]*?<\/style>/gi, "");
        s = s.replace(/<style[\s\S]*$/gi, "");
        s = s.replace(/<thinking[\s\S]*?<\/thinking>/gi, "");
        s = s.replace(/<thinking[\s\S]*$/gi, "");
        s = s.replace(/<think[\s\S]*?<\/think>/gi, "");
        s = s.replace(/<think[\s\S]*$/gi, "");
        s = s.replace(/```[\s\S]*?```/g, "");
        s = s.replace(/```[\s\S]*$/g, "");
        s = s.replace(/<[^>]+>/g, " ");

        var lines = s.split(/\r?\n/);
        var cleanLines = [];
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) { continue; }
            if (line.indexOf("document.getElementById") !== -1) { continue; }
            if (line.indexOf("document.querySelector") !== -1) { continue; }
            if (line.indexOf(".innerText") !== -1 || line.indexOf(".innerHTML") !== -1) { continue; }
            if (line.indexOf("parsed.") !== -1 || line.indexOf("window.") !== -1) { continue; }
            if (line.indexOf("const ") === 0 || line.indexOf("let ") === 0 || line.indexOf("var ") === 0) { continue; }
            if (line.indexOf("function(") !== -1 || line.indexOf("function ") !== -1) { continue; }
            if (/^[{}()[\];,.\s]+$/.test(line)) { continue; }
            if (line.indexOf("');") !== -1 || line.indexOf("\");") !== -1) { continue; }
            cleanLines.push(line);
        }
        var result = cleanLines.join(" ").replace(/\s+/g, " ").trim();
        return result;
    }

    function extractCleanTextReadOnly(mesTextNode) {
        if (!mesTextNode) { return ""; }
        var raw = mesTextNode.textContent || "";
        return cleanStoryText(raw);
    }

    function injectStyles() {
        if (document.getElementById(EXT_ID + "-style")) { return; }
        var style = document.createElement("style");
        style.id = EXT_ID + "-style";
        style.textContent = [
            "#st-ml-float-card { position: fixed; z-index: 2147483640; width: 300px; background: rgba(20, 22, 30, 0.94); color: #f0f0f0; border: 1px solid rgba(255, 255, 255, 0.18); border-radius: 14px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); overflow: hidden; display: none; user-select: none; touch-action: none; }",
            "#st-ml-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; background: rgba(255, 255, 255, 0.07); border-bottom: 1px solid rgba(255, 255, 255, 0.1); cursor: move; font-size: 12px; font-weight: 600; }",
            "#st-ml-status-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #10b981; margin-right: 6px; box-shadow: 0 0 8px #10b981; }",
            "#st-ml-body { padding: 10px 12px; font-size: 13px; line-height: 1.55; color: #e5e7eb; max-height: 96px; overflow: hidden; word-break: break-all; }",
            "#st-ml-footer { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px 8px; font-size: 11px; color: #9ca3af; border-top: 1px solid rgba(255, 255, 255, 0.06); }",
            ".st-ml-btn { cursor: pointer; padding: 2px 7px; border-radius: 6px; background: rgba(255, 255, 255, 0.12); color: #fff; border: none; font-size: 11px; }",
            ".st-ml-btn:hover { background: rgba(255, 255, 255, 0.24); }",
            "#st-ml-quick-pill { position: fixed; z-index: 2147483639; display: flex; align-items: center; background: rgba(20, 22, 30, 0.88); border: 1px solid rgba(255, 255, 255, 0.22); border-radius: 20px; padding: 3px 5px; box-shadow: 0 4px 12px rgba(0,0,0,0.4); font-size: 11px; color: #fff; user-select: none; touch-action: none; cursor: grab; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }",
            "#st-ml-quick-pill:active { cursor: grabbing; }",
            "#st-ml-quick-pill.collapsed { padding: 4px 7px; border-radius: 50%; opacity: 0.65; background: rgba(20, 22, 30, 0.75); }",
            "#st-ml-quick-pill.collapsed:hover { opacity: 1; }",
            ".st-ml-pill-item { cursor: pointer; padding: 3px 7px; border-radius: 14px; transition: background 0.2s; white-space: nowrap; }",
            ".st-ml-pill-item.active { background: rgba(16, 185, 129, 0.28); color: #6ee7b7; font-weight: 600; }",
            ".st-ml-pill-min { cursor: pointer; padding: 2px 6px; border-radius: 12px; color: #9ca3af; font-weight: bold; font-size: 12px; line-height: 1; }",
            ".st-ml-pill-min:hover { color: #fff; background: rgba(255,255,255,0.15); }",
            ".st-ml-pill-sep { width: 1px; height: 12px; background: rgba(255,255,255,0.2); margin: 0 3px; }",
            "#st-ml-pip-modal { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 2147483645; width: 320px; background: rgba(18, 20, 28, 0.98); border: 1px solid rgba(110, 231, 183, 0.45); border-radius: 16px; padding: 14px; color: #fff; box-shadow: 0 16px 40px rgba(0,0,0,0.75); display: none; text-align: center; font-size: 13px; }",
            "#st-ml-pip-modal h4 { margin: 0 0 8px; font-size: 14px; color: #6ee7b7; }",
            "#st-ml-pip-modal p { margin: 0 0 10px; font-size: 12px; color: #d1d5db; line-height: 1.45; }",
            "#st-ml-pip-video-host { width: 100%; border-radius: 10px; overflow: hidden; background: #000; margin-bottom: 10px; border: 1px solid rgba(255,255,255,0.15); }"
        ].join("\n");
        document.head.appendChild(style);
    }

    function ensurePipMedia() {
        if (pipCanvas && pipVideo) { return; }

        pipCanvas = document.createElement("canvas");
        pipCanvas.width = 480;
        pipCanvas.height = 270;
        pipCtx = pipCanvas.getContext("2d");

        pipVideo = document.createElement("video");
        pipVideo.id = "st-ml-pip-video";
        pipVideo.muted = true;
        pipVideo.autoplay = true;
        pipVideo.playsInline = true;
        pipVideo.controls = true;
        pipVideo.setAttribute("muted", "");
        pipVideo.setAttribute("playsinline", "");
        pipVideo.setAttribute("webkit-playsinline", "");
        pipVideo.style.cssText = "position:fixed;right:0;bottom:0;width:240px;height:135px;opacity:0.005;pointer-events:none;z-index:-1;";

        document.body.appendChild(pipVideo);
        drawPipCanvas();

        try {
            if (pipCanvas.captureStream) {
                pipStream = pipCanvas.captureStream(15);
            } else if (pipCanvas.mozCaptureStream) {
                pipStream = pipCanvas.mozCaptureStream(15);
            }
            if (pipStream) {
                pipVideo.srcObject = pipStream;
            }
        } catch (e) {}

        pipVideo.addEventListener("enterpictureinpicture", function () {
            isPipActive = true;
            settings.pipEnabled = true;
            saveSettings();
            updatePillUI();
            hideAndroidGuideModal();
        });

        pipVideo.addEventListener("leavepictureinpicture", function () {
            isPipActive = false;
            settings.pipEnabled = false;
            saveSettings();
            updatePillUI();
        });
    }

    function warmUpVideoSync() {
        ensurePipMedia();
        drawPipCanvas();
        if (pipVideo && pipVideo.paused) {
            var p = pipVideo.play();
            if (p && p.catch) { p.catch(function () {}); }
        }
    }

    function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
        var chars = Array.from(text || "");
        var line = "";
        var lines = [];
        for (var i = 0; i < chars.length; i++) {
            var testLine = line + chars[i];
            var metrics = ctx.measureText(testLine);
            if (metrics.width > maxWidth && line.length > 0) {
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

        ctx.fillStyle = "#12141c";
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = isGenerating ? "#10b981" : "#374151";
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, w - 4, h - 4);

        var elapsed = isGenerating ? Math.floor((Date.now() - genStartTime) / 1000) : 0;
        ctx.fillStyle = isGenerating ? "#6ee7b7" : "#9ca3af";
        ctx.font = "bold 20px sans-serif";
        var statusTitle = isGenerating ? ("● 正在生成 (" + elapsed + "s)") : "○ 待命 / 生成完成";
        ctx.fillText(statusTitle, 20, 38);

        ctx.fillStyle = "#9ca3af";
        ctx.font = "17px sans-serif";
        var countStr = "字数: " + totalCharCount;
        ctx.fillText(countStr, w - 135, 38);

        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(16, 52);
        ctx.lineTo(w - 16, 52);
        ctx.stroke();

        ctx.fillStyle = "#f3f4f6";
        ctx.font = "21px sans-serif";
        var displayStr = latestSnippet || "等待酒馆响应...";
        wrapCanvasText(ctx, displayStr, 20, 88, w - 40, 32, 5);
    }

    function showAndroidGuideModal() {
        var modal = document.getElementById("st-ml-pip-modal");
        if (!modal) { return; }
        var host = document.getElementById("st-ml-pip-video-host");
        if (host && pipVideo) {
            pipVideo.style.cssText = "width:100%;height:160px;opacity:1;pointer-events:auto;display:block;background:#000;";
            pipVideo.controls = true;
            host.appendChild(pipVideo);
            var p = pipVideo.play();
            if (p && p.catch) { p.catch(function () {}); }
        }
        modal.style.display = "block";
    }

    function hideAndroidGuideModal() {
        var modal = document.getElementById("st-ml-pip-modal");
        if (modal) { modal.style.display = "none"; }
        if (pipVideo && pipVideo.parentNode && pipVideo.parentNode.id === "st-ml-pip-video-host") {
            pipVideo.style.cssText = "position:fixed;right:0;bottom:0;width:240px;height:135px;opacity:0.005;pointer-events:none;z-index:-1;";
            document.body.appendChild(pipVideo);
        }
    }

    function toggleCrossScreenPip() {
        ensurePipMedia();
        drawPipCanvas();

        if (document.pictureInPictureElement) {
            document.exitPictureInPicture().catch(function () {});
            isPipActive = false;
            settings.pipEnabled = false;
            saveSettings();
            updatePillUI();
            return;
        }

        if (docPipWindow && !docPipWindow.closed) {
            docPipWindow.close();
            docPipWindow = null;
            isPipActive = false;
            settings.pipEnabled = false;
            saveSettings();
            updatePillUI();
            return;
        }

        try {
            if (pipVideo.paused) {
                var playPromise = pipVideo.play();
                if (playPromise && playPromise.catch) {
                    playPromise.catch(function () {});
                }
            }

            if (typeof pipVideo.requestPictureInPicture === "function") {
                pipVideo.requestPictureInPicture().then(function () {
                    isPipActive = true;
                    settings.pipEnabled = true;
                    saveSettings();
                    updatePillUI();
                }).catch(function () {
                    showAndroidGuideModal();
                });
                return;
            }

            if (typeof pipVideo.webkitSetPresentationMode === "function") {
                pipVideo.webkitSetPresentationMode("picture-in-picture");
                isPipActive = true;
                settings.pipEnabled = true;
                saveSettings();
                updatePillUI();
                return;
            }
        } catch (err) {}

        if (window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === "function") {
            window.documentPictureInPicture.requestWindow({ width: 340, height: 190 }).then(function (pipWin) {
                docPipWindow = pipWin;
                isPipActive = true;
                settings.pipEnabled = true;
                saveSettings();
                updatePillUI();
                pipWin.document.body.style.cssText = "margin:0;background:#12141c;color:#fff;font-family:sans-serif;display:flex;flex-direction:column;justify-content:center;padding:12px;";
                var box = pipWin.document.createElement("div");
                box.id = "st-doc-pip-box";
                box.style.cssText = "font-size:14px;line-height:1.5;word-break:break-all;";
                box.textContent = latestSnippet;
                pipWin.document.body.appendChild(box);
                pipWin.addEventListener("pagehide", function () {
                    docPipWindow = null;
                    isPipActive = false;
                    settings.pipEnabled = false;
                    saveSettings();
                    updatePillUI();
                });
            }).catch(function () {
                showAndroidGuideModal();
            });
            return;
        }

        showAndroidGuideModal();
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
        var pill = document.getElementById("st-ml-quick-pill");
        var btnToggle = document.getElementById("st-ml-pill-toggle");
        var btnPip = document.getElementById("st-ml-pill-pip");
        var btnMin = document.getElementById("st-ml-pill-min");
        var sep1 = document.getElementById("st-ml-pill-sep1");
        var sep2 = document.getElementById("st-ml-pill-sep2");
        var chkEnable = document.getElementById("st-ml-ext-enable");
        var chkShowPill = document.getElementById("st-ml-ext-show-pill");

        if (pill) {
            pill.style.display = settings.showPill !== false ? "flex" : "none";
            if (settings.pillCollapsed) {
                pill.classList.add("collapsed");
            } else {
                pill.classList.remove("collapsed");
            }
        }

        var hideItems = !!settings.pillCollapsed;
        if (btnToggle) {
            btnToggle.style.display = hideItems ? "none" : "inline-block";
            btnToggle.textContent = settings.enabled ? "✨ 预览:开" : "✨ 预览:关";
            if (settings.enabled) {
                btnToggle.classList.add("active");
            } else {
                btnToggle.classList.remove("active");
            }
        }
        if (sep1) { sep1.style.display = hideItems ? "none" : "inline-block"; }
        if (btnPip) {
            btnPip.style.display = hideItems ? "none" : "inline-block";
            btnPip.textContent = isPipActive ? "📺 跨屏:开" : "📺 跨屏";
            if (isPipActive) {
                btnPip.classList.add("active");
            } else {
                btnPip.classList.remove("active");
            }
        }
        if (sep2) { sep2.style.display = hideItems ? "none" : "inline-block"; }
        if (btnMin) {
            btnMin.textContent = hideItems ? "✨" : "−";
            btnMin.title = hideItems ? "展开快捷胶囊 (可按住拖动)" : "收起为迷你圆点 (可按住拖动)";
        }

        if (chkEnable) { chkEnable.checked = !!settings.enabled; }
        if (chkShowPill) { chkShowPill.checked = settings.showPill !== false; }
    }

    function updateCardUI() {
        var card = document.getElementById("st-ml-float-card");
        if (!card) { return; }

        if (!settings.enabled || !isGenerating) {
            if (!isGenerating && card.dataset.manualShow !== "1") {
                card.style.display = "none";
            }
        } else {
            card.style.display = "block";
        }

        var elapsed = isGenerating ? Math.floor((Date.now() - genStartTime) / 1000) : 0;
        var titleEl = document.getElementById("st-ml-title-text");
        var bodyEl = document.getElementById("st-ml-body");
        var metaEl = document.getElementById("st-ml-meta");
        var dotEl = document.getElementById("st-ml-status-dot");

        if (titleEl) {
            titleEl.textContent = isGenerating ? ("正在生成 (" + elapsed + "s)") : "生成预览待命";
        }
        if (dotEl) {
            dotEl.style.background = isGenerating ? "#10b981" : "#6b7280";
            dotEl.style.boxShadow = isGenerating ? "0 0 8px #10b981" : "none";
        }
        if (bodyEl) {
            bodyEl.textContent = latestSnippet;
        }
        if (metaEl) {
            metaEl.textContent = "已生成 " + totalCharCount + " 字";
        }

        drawPipCanvas();

        if (docPipWindow && !docPipWindow.closed) {
            var dBox = docPipWindow.document.getElementById("st-doc-pip-box");
            if (dBox) { dBox.textContent = latestSnippet; }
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
            '  <b>✨ 生成内容悬浮小窗 V7.3 (自由拖拽版)</b>',
            '  <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>',
            '</div>',
            '<div class="inline-drawer-content" style="padding:10px;font-size:13px;line-height:1.7;">',
            '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:6px;">',
            '    <input type="checkbox" id="st-ml-ext-enable" />',
            '    <span>启用生成内容悬浮小窗</span>',
            '  </label>',
            '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:8px;">',
            '    <input type="checkbox" id="st-ml-ext-show-pill" />',
            '    <span>显示悬浮快捷胶囊（胶囊可按住任意拖动，点 − 可收起为小圆点）</span>',
            '  </label>',
            '  <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">',
            '    <span>小窗预览截取字数：</span>',
            '    <input type="number" id="st-ml-ext-limit" class="text_pole" style="width:80px;" min="40" max="500" />',
            '  </div>',
            '  <div style="display:flex;flex-wrap:wrap;gap:8px;">',
            '    <div id="st-ml-ext-test-card" class="menu_button" style="padding:5px 10px;cursor:pointer;">👁️ 预览页内小窗</div>',
            '    <div id="st-ml-ext-open-pip" class="menu_button" style="padding:5px 10px;cursor:pointer;">📺 启动跨屏画中画</div>',
            '    <div id="st-ml-ext-reset-pos" class="menu_button" style="padding:5px 10px;cursor:pointer;">🔄 重置胶囊与小窗位置</div>',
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

        var num = document.getElementById("st-ml-ext-limit");
        if (num) {
            num.value = settings.charLimit || 140;
            num.addEventListener("change", function () {
                var v = parseInt(num.value, 10);
                if (!isNaN(v) && v >= 40 && v <= 500) {
                    settings.charLimit = v;
                    saveSettings();
                }
            });
        }

        var btnTest = document.getElementById("st-ml-ext-test-card");
        if (btnTest) {
            btnTest.addEventListener("click", function () {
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
            });
        }
    }

    function buildUI() {
        injectStyles();

        if (!document.getElementById("st-ml-float-card")) {
            var card = document.createElement("div");
            card.id = "st-ml-float-card";
            card.style.left = (settings.posX || 20) + "px";
            card.style.top = (settings.posY || 80) + "px";

            card.innerHTML = [
                '<div id="st-ml-header">',
                '  <div><span id="st-ml-status-dot"></span><span id="st-ml-title-text">生成预览</span></div>',
                '  <div style="display:flex;gap:6px;">',
                '    <button class="st-ml-btn" id="st-ml-card-pip">📺 跨屏</button>',
                '    <button class="st-ml-btn" id="st-ml-card-close">✕</button>',
                '  </div>',
                '</div>',
                '<div id="st-ml-body">等待酒馆生成内容...</div>',
                '<div id="st-ml-footer">',
                '  <span id="st-ml-meta">已生成 0 字</span>',
                '  <span>零音轨 · 纯只读</span>',
                '</div>'
            ].join("");

            document.body.appendChild(card);

            var header = document.getElementById("st-ml-header");
            makeDraggable(card, header);

            var btnClose = document.getElementById("st-ml-card-close");
            btnClose.addEventListener("click", function () {
                card.dataset.manualShow = "0";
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
                '<h4>📺 安卓跨屏画中画启动器</h4>',
                '<p>当前浏览器限制自动弹出跨屏窗。<br/>请点击下方实时画面右下角的 <b>[画中画 / 全屏]</b> 按钮即可悬浮到桌面：</p>',
                '<div id="st-ml-pip-video-host"></div>',
                '<div style="display:flex;justify-content:center;gap:10px;">',
                '  <button class="st-ml-btn" id="st-ml-modal-float" style="padding:6px 12px;background:#10b981;">开启页内悬浮窗</button>',
                '  <button class="st-ml-btn" id="st-ml-modal-close" style="padding:6px 12px;">关闭提示</button>',
                '</div>'
            ].join("");
            document.body.appendChild(modal);

            document.getElementById("st-ml-modal-close").addEventListener("click", function () {
                hideAndroidGuideModal();
            });
            document.getElementById("st-ml-modal-float").addEventListener("click", function () {
                hideAndroidGuideModal();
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
        updatePillUI();
    }

    function extractLatestGeneratingText() {
        if (!isGenerating) { return; }
        var now = Date.now();
        if (now - lastExtractTime < 220) { return; }
        lastExtractTime = now;

        var chat = document.getElementById("chat");
        if (!chat) { return; }
        var messages = chat.querySelectorAll(".mes");
        if (!messages || messages.length === 0) { return; }
        var lastMes = messages[messages.length - 1];
        var mesText = lastMes.querySelector(".mes_text");
        if (!mesText) { return; }

        var raw = extractCleanTextReadOnly(mesText);
        totalCharCount = raw.length;
        if (raw.length > 0) {
            var limit = settings.charLimit || 140;
            latestSnippet = raw.length > limit ? ("..." + raw.slice(-limit)) : raw;
        }
    }

    function startGenerationState() {
        isGenerating = true;
        genStartTime = Date.now();
        latestSnippet = "正在接收酒馆流式响应...";
        totalCharCount = 0;
        extractLatestGeneratingText();
        updateCardUI();
    }

    function stopGenerationState() {
        if (!isGenerating) { return; }
        extractLatestGeneratingText();
        isGenerating = false;
        updateCardUI();
        setTimeout(function () {
            var card = document.getElementById("st-ml-float-card");
            if (card && !isGenerating && card.dataset.manualShow !== "1") {
                card.style.display = "none";
            }
        }, 3500);
    }

    function bindTavernEvents() {
        try {
            var ctx = (window.SillyTavern && typeof window.SillyTavern.getContext === "function")
                ? window.SillyTavern.getContext()
                : null;
            if (ctx && ctx.eventSource && ctx.event_types) {
                var et = ctx.event_types;
                if (et.GENERATION_STARTED) {
                    ctx.eventSource.on(et.GENERATION_STARTED, startGenerationState);
                }
                if (et.STREAM_TOKEN_RECEIVED) {
                    ctx.eventSource.on(et.STREAM_TOKEN_RECEIVED, function () {
                        if (!isGenerating) { startGenerationState(); }
                        extractLatestGeneratingText();
                        updateCardUI();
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
                if (!isGenerating) { return; }
                extractLatestGeneratingText();
            });
            obs.observe(chatEl, { childList: true, subtree: true, characterData: true });
        }

        if (uiTimer) { clearInterval(uiTimer); }
        uiTimer = setInterval(function () {
            buildExtensionSettingsPanel();
            var stopBtn = document.getElementById("mes_stop");
            var stopVisible = stopBtn && stopBtn.offsetParent !== null && window.getComputedStyle(stopBtn).display !== "none";
            if (stopVisible && !isGenerating) {
                startGenerationState();
            } else if (!stopVisible && isGenerating && (Date.now() - genStartTime > 1800)) {
                stopGenerationState();
            }
            if (isGenerating) {
                extractLatestGeneratingText();
                updateCardUI();
            } else if (isPipActive) {
                drawPipCanvas();
            }
        }, 600);
    }

    function init() {
        setTimeout(function () {
            buildUI();
            bindTavernEvents();
        }, 2500);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
